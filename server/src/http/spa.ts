import { resolve } from "node:path";
import express, { Router } from "express";

/** Static web build + index.html fallback for client-side routes. Never answers /api or non-GET requests. */
export function spaRouter(dir: string): Router {
  const root = resolve(dir);
  const router = Router();
  router.use(express.static(root, { index: false }));
  router.use((req, res, next) => {
    const isApi = req.path === "/api" || req.path.startsWith("/api/");
    if ((req.method !== "GET" && req.method !== "HEAD") || isApi) {
      next();
      return;
    }
    res.set("Cache-Control", "no-cache");
    res.sendFile("index.html", { root });
  });
  return router;
}
