import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { createQueryClient } from "./query-client";
import { queryKeys } from "./query-keys";

describe("createQueryClient", () => {
  it("signs the user out when a mutation gets a 401", async () => {
    const client = createQueryClient();
    client.setQueryData(queryKeys.me, { id: "u1" });
    const mutation = client.getMutationCache().build(client, {
      mutationFn: () => Promise.reject(new ApiError(401, "UNAUTHENTICATED", "Please sign in")),
    });
    await expect(mutation.execute(undefined)).rejects.toThrow("Please sign in");
    expect(client.getQueryData(queryKeys.me)).toBeNull();
  });
});
