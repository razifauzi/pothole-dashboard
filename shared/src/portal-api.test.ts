import { describe, expect, it } from "vitest";
import { ApiErrorBody, BulkTransitionRequest, PotholeListQuery, TransitionRequest } from "./portal-api";

const ID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

describe("TransitionRequest", () => {
  it("accepts a plain verify", () => {
    expect(TransitionRequest.parse({ to: "VERIFIED" })).toEqual({ to: "VERIFIED" });
  });

  it("requires assignedToId when assigning", () => {
    const r = TransitionRequest.safeParse({ to: "ASSIGNED" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["assignedToId"]);
    expect(TransitionRequest.safeParse({ to: "ASSIGNED", assignedToId: ID }).success).toBe(true);
  });

  it("requires rejectionReason when rejecting", () => {
    const r = TransitionRequest.safeParse({ to: "REJECTED" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["rejectionReason"]);
    expect(TransitionRequest.safeParse({ to: "REJECTED", rejectionReason: "SPEED_BUMP" }).success).toBe(true);
  });
});

describe("BulkTransitionRequest", () => {
  it("needs at least one id and applies the same rules", () => {
    expect(BulkTransitionRequest.safeParse({ ids: [], to: "VERIFIED" }).success).toBe(false);
    expect(BulkTransitionRequest.safeParse({ ids: [ID], to: "REJECTED" }).success).toBe(false);
    expect(BulkTransitionRequest.safeParse({ ids: [ID], to: "VERIFIED" }).success).toBe(true);
  });
});

describe("PotholeListQuery", () => {
  it("applies defaults", () => {
    expect(PotholeListQuery.parse({})).toEqual({ sort: "priority", page: 1, pageSize: 25 });
  });

  it("coerces query-string values", () => {
    const q = PotholeListQuery.parse({ page: "2", pageSize: "50", recurring: "true", status: "NEW", from: "2026-11-01" });
    expect(q).toMatchObject({ page: 2, pageSize: 50, recurring: true, status: "NEW", from: "2026-11-01" });
  });

  it("rejects oversized pages and malformed bbox", () => {
    expect(PotholeListQuery.safeParse({ pageSize: "1000" }).success).toBe(false);
    expect(PotholeListQuery.safeParse({ bbox: "1,2,3" }).success).toBe(false);
    expect(PotholeListQuery.safeParse({ bbox: "101.6,3.1,101.7,3.2" }).success).toBe(true);
  });
});

describe("ApiErrorBody", () => {
  it("parses the error envelope", () => {
    const body = { error: { code: "VALIDATION_ERROR", message: "Invalid", fields: { email: "Required" } } };
    expect(ApiErrorBody.parse(body)).toEqual(body);
  });
});
