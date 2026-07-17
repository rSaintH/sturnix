import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase-browser";
import { AppHeader } from "@/components/app-header";
import { OrgProvider, useOrg } from "@/hooks/use-org";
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
      <AuthenticatedContent />
    </OrgProvider>
  );
}

function AuthenticatedContent() {
  const { loading } = useOrg();

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-6">
        {loading ? <Skeleton className="h-64 w-full rounded-lg" /> : <Outlet />}
      </main>
    </div>
  );
}
