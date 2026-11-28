import {
  BulkTransitionRequest,
  CreateDeviceRequest,
  CreateIgnoreZoneRequest,
  CreateNoteFields,
  CreateUserRequest,
  CreateZoneRequest,
  LoginRequest,
  PotholeListQuery,
  TransitionRequest,
  UpdateDeviceRequest,
  UpdateUserRequest,
  type Role,
} from "@pothole/shared";
import { delay, http, HttpResponse } from "msw";
import type { ZodError } from "zod";
import {
  addNote, bulkTransition, dashboardStats, findPothole, getAudit, listPotholes, publicUser, toDetail, toDevice, transitionPothole,
  type DbResult,
} from "./db";
import { mockDb as db } from "./instance";
import { emitMockEvent } from "./live";
import type { DeviceRecord, UserRecord } from "./seed";

const API = "/api/v1";
const SESSION_KEY = "pothole-mock-session";
let memorySession: string | null = null;

function readSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return memorySession;
  }
}
function writeSession(userId: string | null): void {
  memorySession = userId;
  try {
    if (userId) sessionStorage.setItem(SESSION_KEY, userId);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // storage blocked: the in-memory session is used instead
  }
}

function json(data: unknown, status = 200): Response {
  return new HttpResponse(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}
function noContent(): Response {
  return new HttpResponse(null, { status: 204 });
}
function apiError(status: number, code: string, message: string, fields?: Record<string, string>): Response {
  return json({ error: { code, message, ...(fields ? { fields } : {}) } }, status);
}
function invalid(error: ZodError): Response {
  const fields = Object.fromEntries(error.issues.map((i) => [i.path.map(String).join(".") || "_", i.message]));
  return apiError(400, "VALIDATION_ERROR", "Please check the highlighted fields", fields);
}
function fromResult<T>(result: DbResult<T>, status = 200): Response {
  return result.ok ? json(result.value, status) : apiError(result.status, result.code, result.message, result.fields);
}
const notFound = (what: string) => apiError(404, "NOT_FOUND", `${what} not found`);
function requireUser(role?: Role): UserRecord | Response {
  const user = db.users.find((u) => u.id === readSession() && u.active);
  if (!user) return apiError(401, "UNAUTHENTICATED", "Please sign in");
  if (role && user.role !== role) return apiError(403, "FORBIDDEN", "You are not allowed to do this");
  return user;
}
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
function newApiKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const nowIso = () => new Date().toISOString();

const authAndPotholeHandlers = [
  // Realistic latency for every API call; returning nothing falls through to the matching handler.
  http.all(`${API}/*`, async () => {
    await delay(150);
  }),

  http.post(`${API}/auth/login`, async ({ request }) => {
    const body = LoginRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const email = body.data.email.toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === email && u.password === body.data.password);
    if (!user || !user.active) return apiError(401, "UNAUTHENTICATED", "Wrong email or password");
    writeSession(user.id);
    return json({ user: publicUser(user) });
  }),
  http.post(`${API}/auth/logout`, () => {
    writeSession(null);
    return noContent();
  }),
  http.get(`${API}/auth/me`, () => {
    const user = requireUser();
    return user instanceof Response ? user : json({ user: publicUser(user) });
  }),

  http.get(`${API}/potholes`, ({ request }) => {
    const user = requireUser();
    if (user instanceof Response) return user;
    const query = PotholeListQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return invalid(query.error);
    return json(listPotholes(db, user, query.data));
  }),
  http.post(`${API}/potholes/bulk-transition`, async ({ request }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = BulkTransitionRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const result = bulkTransition(db, user, body.data, Date.now());
    for (const potholeId of result.updated) emitMockEvent({ type: "pothole.updated", data: { potholeId, status: body.data.to } });
    return json(result);
  }),
  http.get(`${API}/potholes/:id`, ({ params }) => {
    const user = requireUser();
    if (user instanceof Response) return user;
    const p = findPothole(db, user, String(params.id));
    return p ? json(toDetail(db, p)) : notFound("Pothole");
  }),
  http.post(`${API}/potholes/:id/transition`, async ({ request, params }) => {
    const user = requireUser();
    if (user instanceof Response) return user;
    const body = TransitionRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const result = transitionPothole(db, user, String(params.id), body.data, Date.now());
    if (result.ok) emitMockEvent({ type: "pothole.updated", data: { potholeId: result.value.id, status: result.value.status } });
    return fromResult(result);
  }),
  http.post(`${API}/potholes/:id/notes`, async ({ request, params }) => {
    const user = requireUser();
    if (user instanceof Response) return user;
    const form = await request.formData();
    const fields = CreateNoteFields.safeParse({ text: form.get("text") });
    if (!fields.success) return invalid(fields.error);
    const photo = form.get("photo");
    const photoUrl = photo instanceof File && photo.size > 0 ? URL.createObjectURL(photo) : null;
    return fromResult(addNote(db, user, String(params.id), fields.data.text, photoUrl, Date.now()), 201);
  }),
  http.get(`${API}/potholes/:id/audit`, ({ params }) => {
    const user = requireUser();
    if (user instanceof Response) return user;
    const result = getAudit(db, user, String(params.id));
    return result.ok ? json({ items: result.value }) : fromResult(result);
  }),
  http.get(`${API}/stats/dashboard`, () => {
    const user = requireUser("ADMIN");
    return user instanceof Response ? user : json(dashboardStats(db, Date.now()));
  }),
];

const adminHandlers = [
  // ---- devices ----
  http.get(`${API}/devices`, () => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const now = Date.now();
    return json({ items: db.devices.map((d) => toDevice(db, d, now)) });
  }),
  http.post(`${API}/devices`, async ({ request }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = CreateDeviceRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const device: DeviceRecord = {
      id: crypto.randomUUID(), name: body.data.name, firmwareVersion: null, lastSeenAt: null, batteryPct: null, active: true, createdAt: nowIso(),
    };
    db.devices.push(device);
    return json({ device: toDevice(db, device, Date.now()), apiKey: newApiKey() }, 201);
  }),
  http.patch(`${API}/devices/:id`, async ({ request, params }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = UpdateDeviceRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const device = db.devices.find((d) => d.id === String(params.id));
    if (!device) return notFound("Device");
    Object.assign(device, body.data);
    return json(toDevice(db, device, Date.now()));
  }),
  http.post(`${API}/devices/:id/rotate-key`, ({ params }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const device = db.devices.find((d) => d.id === String(params.id));
    return device ? json({ device: toDevice(db, device, Date.now()), apiKey: newApiKey() }) : notFound("Device");
  }),

  // ---- zones (any signed-in user may read; filters need them) ----
  http.get(`${API}/zones`, () => {
    const user = requireUser();
    return user instanceof Response ? user : json({ items: db.zones });
  }),
  http.post(`${API}/zones`, async ({ request }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = CreateZoneRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const zone = { id: crypto.randomUUID(), ...body.data, createdAt: nowIso() };
    db.zones.push(zone);
    return json(zone, 201);
  }),
  http.delete(`${API}/zones/:id`, ({ params }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const id = String(params.id);
    const index = db.zones.findIndex((z) => z.id === id);
    if (index === -1) return notFound("Zone");
    if (db.users.some((u) => u.zoneId === id)) {
      return apiError(409, "CONFLICT", "Move the crew members in this zone to another zone first");
    }
    db.zones.splice(index, 1);
    for (const p of db.potholes) if (p.zoneId === id) p.zoneId = null;
    return noContent();
  }),

  // ---- ignore zones ----
  http.get(`${API}/ignore-zones`, () => {
    const user = requireUser("ADMIN");
    return user instanceof Response ? user : json({ items: db.ignoreZones });
  }),
  http.post(`${API}/ignore-zones`, async ({ request }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = CreateIgnoreZoneRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const zone = { id: crypto.randomUUID(), ...body.data, createdById: user.id, createdAt: nowIso() };
    db.ignoreZones.push(zone);
    return json(zone, 201);
  }),
  http.delete(`${API}/ignore-zones/:id`, ({ params }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const index = db.ignoreZones.findIndex((z) => z.id === String(params.id));
    if (index === -1) return notFound("Ignore zone");
    db.ignoreZones.splice(index, 1);
    return noContent();
  }),

  // ---- users ----
  http.get(`${API}/users`, () => {
    const user = requireUser("ADMIN");
    return user instanceof Response ? user : json({ items: db.users.map(publicUser) });
  }),
  http.post(`${API}/users`, async ({ request }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = CreateUserRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const email = body.data.email.toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      return apiError(409, "CONFLICT", "Email already in use", { email: "Email already in use" });
    }
    const zoneId = body.data.zoneId ?? null;
    if (zoneId && !db.zones.some((z) => z.id === zoneId)) {
      return apiError(400, "VALIDATION_ERROR", "Unknown zone", { zoneId: "Unknown zone" });
    }
    const created: UserRecord = {
      id: crypto.randomUUID(), name: body.data.name, email: body.data.email, role: body.data.role, zoneId,
      active: true, createdAt: nowIso(), password: body.data.password,
    };
    db.users.push(created);
    return json(publicUser(created), 201);
  }),
  http.patch(`${API}/users/:id`, async ({ request, params }) => {
    const user = requireUser("ADMIN");
    if (user instanceof Response) return user;
    const body = UpdateUserRequest.safeParse(await readJson(request));
    if (!body.success) return invalid(body.error);
    const target = db.users.find((u) => u.id === String(params.id));
    if (!target) return notFound("User");
    const next = { ...target, ...body.data };
    if (next.role === "CREW" && !next.zoneId) {
      return apiError(400, "VALIDATION_ERROR", "Crew members need a zone", { zoneId: "Crew members need a zone" });
    }
    if (target.id === user.id && (!next.active || next.role !== "ADMIN")) {
      return apiError(409, "CONFLICT", "You cannot deactivate or demote your own account");
    }
    Object.assign(target, next);
    return json(publicUser(target));
  }),
];

export const handlers = [...authAndPotholeHandlers, ...adminHandlers];
