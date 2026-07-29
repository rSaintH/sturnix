import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase-browser";
import { AppSidebar } from "@/components/app-sidebar";
import { AppTopbar } from "@/components/app-topbar";
import { CommandPalette } from "@/components/command-palette";
import { PageTitleProvider } from "@/lib/page-title";
import { OrgProvider, useOrg } from "@/hooks/use-org";
import { SystemFilterProvider } from "@/hooks/use-system-filter";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      window.sessionStorage.setItem("agentqueue.auth_return_to", location.href);
      throw redirect({ to: "/auth" });
    }
  },
  component: AuthLayout,
});

function AuthLayout() {
  return (
    <OrgProvider>
      <SystemFilterProvider>
        <AuthenticatedContent />
      </SystemFilterProvider>
    </OrgProvider>
  );
}

function AuthenticatedContent() {
  const { activeRole, loading } = useOrg();
  const location = useLocation();
  const navigate = useNavigate();
  const requesterRouteAllowed =
    location.pathname === "/dashboard" ||
    location.pathname === "/security" ||
    location.pathname === "/new-task" ||
    location.pathname === "/onboarding" ||
    location.pathname.startsWith("/invite/") ||
    location.pathname.startsWith("/system/") ||
    location.pathname.startsWith("/task/");
  const requesterBlocked = activeRole === "requester" && !requesterRouteAllowed;

  useEffect(() => {
    if (requesterBlocked) {
      navigate({ to: "/dashboard", replace: true });
    }
  }, [navigate, requesterBlocked]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <CommandPalette />
      <div
        className="h-1 w-full shrink-0"
        style={{
          background: "linear-gradient(90deg, #6f7d2e 0%, #9a8a34 38%, #c99a4e 70%, #a86a2c 100%)",
        }}
      />
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
        <PageTitleProvider>
          <div className="flex min-w-0 flex-1 flex-col">
            <AppTopbar />
            <main className="flex-1 overflow-x-clip px-6 py-6">
              {loading || requesterBlocked ? (
                <Skeleton className="h-64 w-full rounded-lg" />
              ) : (
                <Outlet />
              )}
            </main>
          </div>
        </PageTitleProvider>
      </div>
    </div>
  );
}
