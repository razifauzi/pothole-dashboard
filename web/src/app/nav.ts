import type { Role } from "@pothole/shared";
import {
  BriefcaseIcon, CpuIcon, LayoutDashboardIcon, ListChecksIcon, MapIcon, ShapesIcon, UsersIcon, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: Record<Role, NavItem[]> = {
  ADMIN: [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
    { to: "/map", label: "Map", icon: MapIcon },
    { to: "/potholes", label: "Potholes", icon: ListChecksIcon },
    { to: "/devices", label: "Devices", icon: CpuIcon },
    { to: "/zones", label: "Zones", icon: ShapesIcon },
    { to: "/users", label: "Users", icon: UsersIcon },
  ],
  CREW: [{ to: "/jobs", label: "My jobs", icon: BriefcaseIcon }],
};
