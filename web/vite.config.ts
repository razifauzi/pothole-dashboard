/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  // Mock backend switch: on in `vite dev` unless VITE_USE_MOCKS=false; off in builds unless VITE_USE_MOCKS=true.
  const flag = loadEnv(mode, process.cwd(), "VITE_").VITE_USE_MOCKS ?? process.env.VITE_USE_MOCKS;
  const useMocks = flag === "true" || (command === "serve" && flag !== "false");
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    // A literal, so production builds drop the mock chunk; public/ only holds the MSW worker.
    define: { __USE_MOCKS__: JSON.stringify(useMocks) },
    build: { copyPublicDir: useMocks },
    server: { port: 5173, proxy: { "/api": "http://localhost:3000" } },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      // jsdom workers start slowly on Windows; one fork per core times out worker startup.
      maxWorkers: 4,
    },
  };
});
