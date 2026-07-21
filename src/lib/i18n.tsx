import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { messages, type Locale, type Namespace } from "@/locales";

const STORAGE_KEY = "aq-locale";
const SUPPORTED: Locale[] = ["pt", "en"];

export function detectLocale(): Locale {
  if (typeof window === "undefined") return "pt";
  const stored = window.localStorage.getItem(STORAGE_KEY) as Locale | null;
  if (stored && SUPPORTED.includes(stored)) return stored;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const raw of langs) {
    const code = raw.toLowerCase().split("-")[0];
    if (SUPPORTED.includes(code as Locale)) return code as Locale;
  }
  // Idioma do navegador não suportado → inglês.
  return "en";
}

type Vars = Record<string, string | number>;

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? `{{${k}}}`));
}

type I18nContextValue = {
  locale: Locale;
  setLocale: (l: Locale) => void;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("pt");

  useEffect(() => {
    setLocaleState(detectLocale());
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === "pt" ? "pt-BR" : locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    window.localStorage.setItem(STORAGE_KEY, l);
    setLocaleState(l);
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n deve ser usado dentro de I18nProvider");
  return ctx;
}

export function useLocale() {
  return useI18n();
}

/**
 * Retorna uma função de tradução escopada a um namespace.
 * Uso: const t = useT("dashboard"); t("title"); t("greeting", { name })
 * Fallback: locale ausente → pt → a própria chave.
 */
export function useT<N extends Namespace>(namespace: N) {
  const { locale } = useI18n();
  return useCallback(
    (key: keyof (typeof messages)["pt"][N], vars?: Vars): string => {
      const nsCurrent = messages[locale]?.[namespace] as Record<string, string> | undefined;
      const nsFallback = messages.pt[namespace] as Record<string, string>;
      const template = nsCurrent?.[key as string] ?? nsFallback?.[key as string] ?? String(key);
      return interpolate(template, vars);
    },
    [locale, namespace],
  );
}
