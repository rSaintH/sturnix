import { Link } from "@tanstack/react-router";
import { useLocale, useT } from "@/lib/i18n";
import { CONTACT_EMAIL } from "@/locales/legal";

type Section = { heading: string; body: string };

/** Shared layout for /privacy and /eula: title, PT/EN switch, sections and contact. */
export function LegalPage({
  title,
  intro,
  sections,
  contactHeading,
  contactLead,
}: {
  title: string;
  intro: string;
  sections: Section[];
  contactHeading: string;
  contactLead: string;
}) {
  const t = useT("legal");
  const { locale, setLocale } = useLocale();

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-6 py-12 text-sm leading-relaxed text-foreground">
      <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">
          ← {t("back")}
        </Link>
        <div role="group" aria-label={t("language")} className="flex gap-1">
          {(
            [
              ["pt", "Português"],
              ["en", "English"],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              aria-pressed={locale === code}
              onClick={() => setLocale(code)}
              className={
                "rounded px-2 py-1 transition-colors " +
                (locale === code ? "bg-muted font-medium text-foreground" : "hover:text-foreground")
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">{t("updated")}</p>
      <p>{intro}</p>

      {sections.map((s) => (
        <section key={s.heading} className="space-y-4">
          <h2 className="text-lg font-semibold">{s.heading}</h2>
          <p>{s.body}</p>
        </section>
      ))}

      <h2 className="text-lg font-semibold">{contactHeading}</h2>
      <p>
        {contactLead}{" "}
        <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">
          {CONTACT_EMAIL}
        </a>
        .
      </p>
    </div>
  );
}
