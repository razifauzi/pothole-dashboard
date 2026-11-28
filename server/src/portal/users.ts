import { Prisma, type PrismaClient, type User as DbUser } from "@prisma/client";
import type { CreateUserRequest, UpdateUserRequest } from "@pothole/shared";
import { hashPassword } from "../auth/password";
import { AppError, notFound, validationError } from "../lib/errors";
import type { Actor } from "./actor";

const emailTaken = () => new AppError(409, "CONFLICT", "Email already in use", { email: "Email already in use" });
const unknownZone = () => validationError({ zoneId: "Unknown zone" }, "Unknown zone");

async function zoneExists(prisma: PrismaClient, id: string): Promise<boolean> {
  return (await prisma.zone.count({ where: { id } })) > 0;
}

/** Emails are stored lower-cased, so uniqueness and login are case-insensitive. */
export async function createUser(prisma: PrismaClient, input: CreateUserRequest): Promise<DbUser> {
  const email = input.email.toLowerCase();
  const zoneId = input.zoneId ?? null;
  if (zoneId && !(await zoneExists(prisma, zoneId))) throw unknownZone();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) throw emailTaken();
  try {
    return await prisma.user.create({
      data: { name: input.name, email, passwordHash: await hashPassword(input.password), role: input.role, zoneId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw emailTaken();
    throw err;
  }
}

export async function updateUser(prisma: PrismaClient, actor: Actor, id: string, input: UpdateUserRequest): Promise<DbUser> {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw notFound("User");
  const role = input.role ?? target.role;
  const zoneId = input.zoneId === undefined ? target.zoneId : input.zoneId;
  const active = input.active ?? target.active;
  if (role === "CREW" && !zoneId) throw validationError({ zoneId: "Crew members need a zone" }, "Crew members need a zone");
  if (zoneId && zoneId !== target.zoneId && !(await zoneExists(prisma, zoneId))) throw unknownZone();
  if (target.id === actor.id && (!active || role !== "ADMIN")) {
    throw new AppError(409, "CONFLICT", "You cannot deactivate or demote your own account");
  }
  return prisma.user.update({
    where: { id },
    data: {
      name: input.name,
      role,
      zoneId,
      active,
      ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
    },
  });
}
