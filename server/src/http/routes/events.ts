import { Router } from "express";
import type { AppDeps } from "../app";
import { currentUser, requireAuth } from "../user-auth";

export function eventsRouter(deps: AppDeps): Router {
  const router = Router();

  router.get("/", requireAuth(deps), (_req, res) => {
    const user = currentUser(res);
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 5000\n: connected\n\n");

    const unsubscribe = deps.events.subscribe(({ event, crewIds }) => {
      if (user.role !== "ADMIN" && !crewIds.includes(user.id)) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    });
    // Comments keep Cloudflare/Traefik from closing an idle stream (~100 s at Cloudflare).
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), deps.sseKeepaliveMs);

    res.on("close", () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  return router;
}
