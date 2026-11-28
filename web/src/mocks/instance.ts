import { createSeedDb } from "./seed";

/** The in-memory database shared by MSW handlers and the live feed. Re-seeded on every page load. */
export const mockDb = createSeedDb();
