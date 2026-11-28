import { CreateUserRequest, UpdateUserRequest, type UserListResponse } from "@pothole/shared";
import { Router } from "express";
import { toUser } from "../../portal/serializers";
import { createUser, updateUser } from "../../portal/users";
import type { AppDeps } from "../app";
import { currentUser, requireAuth, requireRole } from "../user-auth";
import { parseId, parseOr400 } from "../validate";

export function usersRouter(deps: AppDeps): Router {
  const router = Router();
  router.use(requireAuth(deps), requireRole("ADMIN"));

  router.get("/", async (_req, res) => {
    const users = await deps.prisma.user.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    res.json({ items: users.map(toUser) } satisfies UserListResponse);
  });

  router.post("/", async (req, res) => {
    const body = parseOr400(CreateUserRequest, req.body);
    res.status(201).json(toUser(await createUser(deps.prisma, body)));
  });

  router.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id, "User");
    const body = parseOr400(UpdateUserRequest, req.body);
    res.json(toUser(await updateUser(deps.prisma, currentUser(res), id, body)));
  });

  return router;
}
