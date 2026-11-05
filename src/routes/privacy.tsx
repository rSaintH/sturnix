import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/privacy")({
  ssr: false,
  component: PrivacyPage,
});

function PrivacyPage() {
  const t = useT("legal");
  return (
    <LegalPage
      title={t("privacyTitle")}
      intro={t("privacyIntro")}
      sections={[
        { heading: t("privacyH1"), body: t("privacyP1") },
        { heading: t("privacyH2"), body: t("privacyP2") },
        { heading: t("privacyH3"), body: t("privacyP3") },
        { heading: t("privacyH4"), body: t("privacyP4") },
      ]}
      contactHeading={t("privacyH5")}
      contactLead={t("privacyContact")}
    />
  );
}
