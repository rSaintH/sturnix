import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { messages, type Locale, type Namespace } from "@/locales";

const STORAGE_KEY = "aq-locale";
const SUPPORTED: Locale[] = ["pt", "en"];

export function detectLocale(): Locale {
  if (typeof window === "undefined") return "pt";
  let stored: Locale | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY) as Locale | null;
  } catch {
    // Continua pela preferência do navegador quando storage não está disponível.
  }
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
  const bootLocaleRef = useRef<Locale | null>(null);

  useEffect(() => {
    const detected = detectLocale();
    bootLocaleRef.current = detected;
    document.documentElement.lang = detected === "pt" ? "pt-BR" : detected;
    setLocaleState(detected);
  }, []);

  useEffect(() => {
    if (bootLocaleRef.current) {
      if (locale !== bootLocaleRef.current) return;
      bootLocaleRef.current = null;
    }
    document.documentElement.lang = locale === "pt" ? "pt-BR" : locale;
  }, [locale]);

  useEffect(() => {
    const syncLocale = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEY) {
        setLocaleState(detectLocale());
      }
    };
    window.addEventListener("storage", syncLocale);
    return () => window.removeEventListener("storage", syncLocale);
  }, []);

  const setLocale = useCallback((l: Locale) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // Mantém a escolha durante a sessão mesmo sem storage persistente.
    }
    document.documentElement.lang = l === "pt" ? "pt-BR" : l;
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
