import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useOrg } from "@/hooks/use-org";

// Filtro global de sistema, dirigido pelo seletor da topbar. Vale para as
// páginas de escopo de sistema (activity, insights, deployments). `null` = todos.
// Persistido em localStorage e resetado ao trocar de org.

type SystemFilterValue = {
  systemFilter: string | null; // slug do sistema, ou null p/ "todos"
  setSystemFilter: (slug: string | null) => void;
};

const STORAGE_KEY = "agentqueue.system_filter";
const SystemFilterContext = createContext<SystemFilterValue | null>(null);

export function SystemFilterProvider({ children }: { children: React.ReactNode }) {
  const { activeOrg } = useOrg();
  const [systemFilter, setFilter] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(STORAGE_KEY);
  });

  // Reseta o filtro ao trocar de organização (o slug é escopado à org).
  const orgRef = useRef<string | undefined>(activeOrg?.id);
  useEffect(() => {
    if (orgRef.current !== activeOrg?.id) {
      orgRef.current = activeOrg?.id;
      setFilter(null);
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, [activeOrg?.id]);

  const setSystemFilter = useCallback((slug: string | null) => {
    setFilter(slug);
    if (slug) window.localStorage.setItem(STORAGE_KEY, slug);
    else window.localStorage.removeItem(STORAGE_KEY);
  }, []);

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
