import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./test/test-env";

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DATABASE_URL, LOG_LEVEL: "silent" },
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
