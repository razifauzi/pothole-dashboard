import { Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useAuth } from "@/auth/auth-context";
import { SEVERITY_LABEL } from "@/lib/labels";
import { useLiveEvents } from "@/realtime/use-live-events";
import { AppSidebar } from "./app-sidebar";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

export function AppShell() {
  const { user } = useAuth();
  const navigate = useNavigate();

  useLiveEvents({
    onReportCreated:
      user?.role === "ADMIN"
        ? (event) =>
            toast.info(event.data.isNewPothole ? "New pothole detected" : "New report on an open pothole", {
              description: `${SEVERITY_LABEL[event.data.severityLevel]} severity`,
              action: { label: "View", onClick: () => navigate(`/potholes/${event.data.potholeId}`) },
            })
        : undefined,
  });

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-5" />
          <span className="text-sm text-muted-foreground">Road maintenance</span>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <div className="flex-1 p-4 md:p-6">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
