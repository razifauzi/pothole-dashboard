import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, apiRequest, buildQuery, errorMessage } from "./client";

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => fetchMock.mockReset());

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("buildQuery", () => {
  it("skips empty values and serialises the rest", () => {
    expect(buildQuery({ status: "NEW", page: 2, recurring: true, q: "", zoneId: undefined, x: null })).toBe(
      "?status=NEW&page=2&recurring=true",
    );
    expect(buildQuery({})).toBe("");
  });
});

describe("apiRequest", () => {
  it("prefixes /api/v1, sends cookies and parses the body with the schema", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    const result = await apiRequest("/things", z.object({ ok: z.boolean() }), { query: { page: 1 } });
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/v1/things?page=1");
    expect(init).toMatchObject({ method: "GET", credentials: "include" });
  });

  it("sends JSON bodies with a content type", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    await apiRequest("/things", z.object({ ok: z.boolean() }), { method: "POST", json: { a: 1 } });
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toMatchObject({ "Content-Type": "application/json" });
  });

  it("maps the error envelope to ApiError with code, message and fields", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: "VALIDATION_ERROR", message: "Invalid request", fields: { email: "Required" } } }, 400),
    );
    const err = await apiRequest("/users", z.object({})).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: "VALIDATION_ERROR", message: "Invalid request", fields: { email: "Required" } });
  });

  it("maps a 409 INVALID_TRANSITION", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "INVALID_TRANSITION", message: "Cannot move from NEW to FIXED" } }, 409));
    await expect(apiRequest("/potholes/1/transition", z.object({}))).rejects.toMatchObject({
      status: 409,
      code: "INVALID_TRANSITION",
      fields: {},
    });
  });

  it("falls back to HTTP_<status> for non-JSON errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502, statusText: "Bad Gateway" }));
    await expect(apiRequest("/x", z.object({}))).rejects.toMatchObject({ status: 502, code: "HTTP_502", message: "Bad Gateway" });
  });

  it("turns network failures into NETWORK_ERROR", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiRequest("/x", z.object({}))).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("rejects responses that do not match the contract", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: "yes" }));
    await expect(apiRequest("/x", z.object({ ok: z.boolean() }))).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("returns undefined for 204", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(apiRequest("/auth/logout", z.undefined(), { method: "POST" })).resolves.toBeUndefined();
  });
});

describe("errorMessage", () => {
  it("uses the API message or a generic fallback", () => {
    expect(errorMessage(new ApiError(409, "INVALID_TRANSITION", "Nope"))).toBe("Nope");
    expect(errorMessage(new Error("boom"))).toBe("Something went wrong. Please try again.");
  });
});
