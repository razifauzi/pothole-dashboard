import type { Role } from "@pothole/shared";

/** The signed-in user a portal service acts for. */
export interface Actor {
  id: string;
  name: string;
  role: Role;
}
