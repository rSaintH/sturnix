import { useQuery } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase-browser";
import type { Database } from "@/integrations/supabase/types";

export type SystemDeployment = Database["public"]["Tables"]["system_deployments"]["Row"];

export class DeploymentSyncError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "DeploymentSyncError";
  }
}

async function errorCode(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await error.context.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      // A resposta pode não ser JSON; usamos o erro genérico abaixo.
    }
  }
  return error instanceof Error ? error.message : "deployment_sync_failed";
}

async function syncDeployments(orgId: string, systemId: string) {
  const { data, error } = await supabase.functions.invoke("github-app", {
    body: { action: "sync_deployments", org_id: orgId, system_id: systemId },
  });
  if (error) throw new DeploymentSyncError(await errorCode(error));
  if (data?.error) throw new DeploymentSyncError(String(data.error));
  return (data?.deployments ?? []) as SystemDeployment[];
}

export function useSystemDeployments({
  orgId,
  systemId,
  repo,
  poll = false,
}: {
  orgId: string | undefined;
  systemId: string | undefined;
  repo: string | null | undefined;
  poll?: boolean;
}) {
  return useQuery({
    queryKey: ["system-deployments", orgId, systemId, repo],
    enabled: !!orgId && !!systemId && !!repo,
    queryFn: () => syncDeployments(orgId!, systemId!),
    staleTime: 60_000,
    refetchInterval: poll ? (query) => (query.state.status === "success" ? 60_000 : false) : false,
    retry: (failureCount, error) => {
      if (
        error instanceof DeploymentSyncError &&
        ["deployments_permission_required", "repository_not_installed"].includes(error.code)
      ) {
        return false;
      }
      return failureCount < 1;
    },
  });
}
