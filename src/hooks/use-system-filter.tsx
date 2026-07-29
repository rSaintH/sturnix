import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useOrg } from "@/hooks/use-org";

// Filtro global de sistema, dirigido pelo seletor da topbar. Vale para as
// páginas de escopo de sistema (activity, insights, deployments). `null` = todos.
// Persistido por organização em localStorage. Cada org recupera seu último
// filtro sem reaproveitar um slug que pertença a outra.

type SystemFilterValue = {
  systemFilter: string | null; // slug do sistema, ou null p/ "todos"
  setSystemFilter: (slug: string | null) => void;
};

const LEGACY_STORAGE_KEY = "agentqueue.system_filter";
const storageKey = (orgId: string) => `${LEGACY_STORAGE_KEY}:${orgId}`;
const SystemFilterContext = createContext<SystemFilterValue | null>(null);

export function SystemFilterProvider({ children }: { children: React.ReactNode }) {
  const { activeOrg } = useOrg();
  const [filterState, setFilterState] = useState<{
    orgId: string;
    slug: string | null;
  } | null>(null);
  const activeOrgId = activeOrg?.id;
  const systemFilter =
    filterState !== null && filterState.orgId === activeOrgId ? filterState.slug : null;

  // A org é carregada assincronamente. Só lemos o cache depois de conhecê-la;
  // assim a primeira transição undefined → org não apaga a preferência salva.
  useEffect(() => {
    if (!activeOrgId) {
      setFilterState(null);
      return;
    }

    let stored: string | null = null;
    try {
      const scopedKey = storageKey(activeOrgId);
      stored = window.localStorage.getItem(scopedKey);
      const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!stored && legacy) {
        stored = legacy;
        window.localStorage.setItem(scopedKey, legacy);
      }
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Sem storage, o filtro segue válido apenas para a sessão atual.
    }
    setFilterState({ orgId: activeOrgId, slug: stored });
  }, [activeOrgId]);

  const setSystemFilter = useCallback(
    (slug: string | null) => {
      if (!activeOrgId) return;
      setFilterState({ orgId: activeOrgId, slug });
      try {
        if (slug) window.localStorage.setItem(storageKey(activeOrgId), slug);
        else window.localStorage.removeItem(storageKey(activeOrgId));
      } catch {
        // O estado React continua funcional quando storage está indisponível.
      }
    },
    [activeOrgId],
  );

  return (
    <SystemFilterContext.Provider value={{ systemFilter, setSystemFilter }}>
      {children}
    </SystemFilterContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSystemFilter() {
  const ctx = useContext(SystemFilterContext);
  if (!ctx) throw new Error("useSystemFilter deve ser usado dentro de SystemFilterProvider");
  return ctx;
}
