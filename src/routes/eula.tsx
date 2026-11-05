import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/eula")({
  ssr: false,
  component: EulaPage,
});

function EulaPage() {
  const t = useT("legal");
  return (
    <LegalPage
      title={t("termsTitle")}
      intro={t("termsIntro")}
      sections={[
        { heading: t("termsH1"), body: t("termsP1") },
        { heading: t("termsH2"), body: t("termsP2") },
        { heading: t("termsH3"), body: t("termsP3") },
      ]}
      contactHeading={t("termsH4")}
      contactLead={t("termsContact")}
    />
  );
}
