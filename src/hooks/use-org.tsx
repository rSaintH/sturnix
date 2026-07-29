import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { supabase } from "@/lib/supabase-browser";

export type OrgRole = "owner" | "admin" | "member" | "requester";
export type TrustedKeysSyncMode = "direct" | "pull_request";

export type Org = {
  id: string;
  name: string;
  slug: string;
  trusted_keys_sync_mode: TrustedKeysSyncMode;
};

type OrgMembership = { role: OrgRole; org: Org };

type OrgContextValue = {
  orgs: Org[];
  activeOrg: Org | null;
  activeRole: OrgRole | null;
  setActiveOrg: (orgId: string) => void;
  loading: boolean;
};

const STORAGE_KEY = "agentqueue.active_org";
const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeOrgId, setActiveOrgId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(STORAGE_KEY);
  });

  // Auto-join por domínio verificado: roda uma vez por sessão, antes da primeira
  // listagem de memberships. É idempotente do lado do banco.
  const domainSyncDone = useRef(false);

  const { data: memberships = [], isLoading } = useQuery({
    queryKey: ["org-memberships"],
    queryFn: async () => {
      // Filtra pelas memberships DA CONTA logada. A RLS de org_members permite ver
      // todos os membros das orgs do usuário; sem este filtro, orgs com mais de um
      // membro apareciam duplicadas (uma linha por membro).
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return [] as OrgMembership[];
      if (!domainSyncDone.current) {
        domainSyncDone.current = true;
        // Falha aqui não pode derrubar a listagem: auto-join é complementar.
        const { error: syncError } = await supabase.rpc("sync_domain_memberships");
        if (syncError) console.warn("sync_domain_memberships", syncError.message);
      }
      const { data, error } = await supabase
        .from("org_members")
        .select("role, orgs(id, name, slug, trusted_keys_sync_mode)")
        .eq("user_id", uid)
        .order("created_at");
      if (error) throw error;
      return (data ?? [])
        .filter((row) => row.orgs)
        .map((row) => ({ role: row.role as OrgRole, org: row.orgs as Org })) as OrgMembership[];
    },
  });

  useEffect(() => {
    if (isLoading) return;
    if (memberships.length === 0) {
      setActiveOrgId(null);
      window.localStorage.removeItem(STORAGE_KEY);
      const isEntryRoute =
        location.pathname === "/onboarding" || location.pathname.startsWith("/invite/");
      if (!isEntryRoute) navigate({ to: "/onboarding", replace: true });
      return;
    }
    if (!memberships.some((membership) => membership.org.id === activeOrgId)) {
      const firstId = memberships[0].org.id;
      setActiveOrgId(firstId);
      window.localStorage.setItem(STORAGE_KEY, firstId);
    }
  }, [activeOrgId, isLoading, location.pathname, memberships, navigate]);

  const setActiveOrg = useCallback((orgId: string) => {
    setActiveOrgId(orgId);
    window.localStorage.setItem(STORAGE_KEY, orgId);
  }, []);

  const activeMembership = memberships.find((membership) => membership.org.id === activeOrgId);
  const value = useMemo<OrgContextValue>(
    () => ({
      orgs: memberships.map((membership) => membership.org),
      activeOrg: activeMembership?.org ?? null,
      activeRole: activeMembership?.role ?? null,
      setActiveOrg,
      loading: isLoading,
    }),
    [activeMembership, isLoading, memberships, setActiveOrg],
  );

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

// O provider e o hook compartilham o mesmo contexto por contrato desta unidade.
// eslint-disable-next-line react-refresh/only-export-components
export function useOrg() {
  const context = useContext(OrgContext);
  if (!context) throw new Error("useOrg deve ser usado dentro de OrgProvider");
  return context;
}
