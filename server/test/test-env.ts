// Override with TEST_DATABASE_URL to give parallel worktrees their own database.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://pothole:pothole@localhost:5433/pothole_test";
