/**
 * Mock backend switch, set in vite.config.ts. On in `vite dev` unless VITE_USE_MOCKS=false; off in builds unless VITE_USE_MOCKS=true.
 * Example: `VITE_USE_MOCKS=false npm run dev -w @pothole/web` proxies /api to the real server on :3000.
 */
export const USE_MOCKS: boolean = __USE_MOCKS__;
