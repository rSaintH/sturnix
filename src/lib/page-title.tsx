import { createContext, useContext, useEffect, useState } from "react";

type PageTitleContextValue = {
  title: string | null;
  setTitle: (title: string | null) => void;
};

const PageTitleContext = createContext<PageTitleContextValue | null>(null);

export function PageTitleProvider({ children }: { children: React.ReactNode }) {
  const [title, setTitle] = useState<string | null>(null);
  return (
    <PageTitleContext.Provider value={{ title, setTitle }}>{children}</PageTitleContext.Provider>
  );
}

/** Lido pela topbar para renderizar o título centralizado. */
export function usePageTitleValue(): string | null {
  return useContext(PageTitleContext)?.title ?? null;
}

/** Chamado por cada página para publicar seu título na topbar. */
export function usePageTitle(title: string | null | undefined) {
  const ctx = useContext(PageTitleContext);
  useEffect(() => {
    ctx?.setTitle(title ?? null);
    return () => ctx?.setTitle(null);
  }, [title, ctx]);
}
