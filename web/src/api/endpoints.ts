import {
  AuditListResponse,
  AuthResponse,
  BulkTransitionResponse,
  DashboardStats,
  Device,
  DeviceListResponse,
  DeviceWithKey,
  IgnoreZone,
  IgnoreZoneListResponse,
  Note,
  PotholeDetail,
  PotholeListResponse,
  PotholeSummary,
  User,
  UserListResponse,
  Zone,
  ZoneListResponse,
  type AuditEvent,
  type BulkTransitionRequest,
  type CreateDeviceRequest,
  type CreateIgnoreZoneRequest,
  type CreateUserRequest,
  type CreateZoneRequest,
  type LoginRequest,
  type PotholeListParams,
  type TransitionRequest,
  type UpdateDeviceRequest,
  type UpdateUserRequest,
} from "@pothole/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const NoContent = z.undefined();

// ---- auth ----
export async function login(body: LoginRequest): Promise<User> {
  return (await apiRequest("/auth/login", AuthResponse, { method: "POST", json: body })).user;
}
export async function logout(): Promise<void> {
  await apiRequest("/auth/logout", NoContent, { method: "POST" });
}
export async function getMe(): Promise<User> {
  return (await apiRequest("/auth/me", AuthResponse)).user;
}

// ---- potholes ----
export function listPotholes(params: PotholeListParams): Promise<PotholeListResponse> {
  return apiRequest("/potholes", PotholeListResponse, { query: params });
}
export function getPothole(id: string): Promise<PotholeDetail> {
  return apiRequest(`/potholes/${id}`, PotholeDetail);
}
export function transitionPothole(id: string, body: TransitionRequest): Promise<PotholeSummary> {
  return apiRequest(`/potholes/${id}/transition`, PotholeSummary, { method: "POST", json: body });
}
export function bulkTransition(body: BulkTransitionRequest): Promise<BulkTransitionResponse> {
  return apiRequest("/potholes/bulk-transition", BulkTransitionResponse, { method: "POST", json: body });
}
export function addNote(potholeId: string, input: { text: string; photo?: File }): Promise<Note> {
  const form = new FormData();
  form.set("text", input.text);
  if (input.photo) form.set("photo", input.photo);
  return apiRequest(`/potholes/${potholeId}/notes`, Note, { method: "POST", form });
}
export async function getAudit(potholeId: string): Promise<AuditEvent[]> {
  return (await apiRequest(`/potholes/${potholeId}/audit`, AuditListResponse)).items;
}

// ---- dashboard ----
export function getDashboardStats(): Promise<DashboardStats> {
  return apiRequest("/stats/dashboard", DashboardStats);
}

// ---- devices ----
export async function listDevices(): Promise<Device[]> {
  return (await apiRequest("/devices", DeviceListResponse)).items;
}
export function createDevice(body: CreateDeviceRequest): Promise<DeviceWithKey> {
  return apiRequest("/devices", DeviceWithKey, { method: "POST", json: body });
}
export function updateDevice(id: string, body: UpdateDeviceRequest): Promise<Device> {
  return apiRequest(`/devices/${id}`, Device, { method: "PATCH", json: body });
}
export function rotateDeviceKey(id: string): Promise<DeviceWithKey> {
  return apiRequest(`/devices/${id}/rotate-key`, DeviceWithKey, { method: "POST" });
}

// ---- zones & ignore zones ----
export async function listZones(): Promise<Zone[]> {
  return (await apiRequest("/zones", ZoneListResponse)).items;
}
export function createZone(body: CreateZoneRequest): Promise<Zone> {
  return apiRequest("/zones", Zone, { method: "POST", json: body });
}
export async function deleteZone(id: string): Promise<void> {
  await apiRequest(`/zones/${id}`, NoContent, { method: "DELETE" });
}
export async function listIgnoreZones(): Promise<IgnoreZone[]> {
  return (await apiRequest("/ignore-zones", IgnoreZoneListResponse)).items;
}
export function createIgnoreZone(body: CreateIgnoreZoneRequest): Promise<IgnoreZone> {
  return apiRequest("/ignore-zones", IgnoreZone, { method: "POST", json: body });
}
export async function deleteIgnoreZone(id: string): Promise<void> {
  await apiRequest(`/ignore-zones/${id}`, NoContent, { method: "DELETE" });
}

// ---- users ----
export async function listUsers(): Promise<User[]> {
  return (await apiRequest("/users", UserListResponse)).items;
}
export function createUser(body: CreateUserRequest): Promise<User> {
  return apiRequest("/users", User, { method: "POST", json: body });
}
export function updateUser(id: string, body: UpdateUserRequest): Promise<User> {
  return apiRequest(`/users/${id}`, User, { method: "PATCH", json: body });
}
