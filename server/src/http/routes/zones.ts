import {
  CreateIgnoreZoneRequest, CreateZoneRequest, UpdateIgnoreZoneRequest, UpdateZoneRequest,
  type IgnoreZoneListResponse, type ZoneListResponse,
} from "@pothole/shared";
import { Router } from "express";
import {
  createIgnoreZone, createZone, deleteIgnoreZone, deleteZone, listIgnoreZones, listZones, updateIgnoreZone, updateZone,
} from "../../portal/geo-zones";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

/** Any signed-in user may read zones (filters need them); writes are ADMIN-only. */
export function zonesRouter(deps: AppDeps): Router {
  const router = Router();
  const admin = requireRole("ADMIN");
  router.use(requireAuth(deps));

  router.get("/", async (_req, res) => {
    res.json({ items: await listZones(deps.prisma) } satisfies ZoneListResponse);
  });
  router.post("/", admin, async (req, res) => {
    res.status(201).json(await createZone(deps.prisma, parseOr400(CreateZoneRequest, req.body)));
  });
  router.patch("/:id", admin, async (req, res) => {
    const id = parseId(req.params.id, "Zone");
    res.json(await updateZone(deps.prisma, id, parseOr400(UpdateZoneRequest, req.body)));
  });
  router.delete("/:id", admin, async (req, res) => {
    await deleteZone(deps.prisma, parseId(req.params.id, "Zone"));
    res.status(204).end();
  });
  return router;
}

export function ignoreZonesRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    res.json({ items: await listIgnoreZones(deps.prisma) } satisfies IgnoreZoneListResponse);
  });
  router.post("/", async (req, res) => {
    const body = parseOr400(CreateIgnoreZoneRequest, req.body);
    res.status(201).json(await createIgnoreZone(deps.prisma, currentUser(res).id, body));
  });
  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "Ignore zone");
    res.json(await updateIgnoreZone(deps.prisma, id, parseOr400(UpdateIgnoreZoneRequest, req.body)));
  });
  router.delete("/:id", async (req, res) => {
    await deleteIgnoreZone(deps.prisma, parseId(req.params.id, "Ignore zone"));
    res.status(204).end();
  });
  return router;
}
