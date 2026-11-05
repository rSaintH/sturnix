import { Link, createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { detectLocale, useLocale, useT } from "@/lib/i18n";
import { initLanding, type QueueState } from "@/components/landing/landing-motion";
import landingCss from "@/components/landing/landing.css?url";

const FONTS =
  "https://fonts.googleapis.com/css2?family=Darker+Grotesque:wght@500..900&family=Schibsted+Grotesk:wght@400..700&display=swap";
const NPM_URL = "https://www.npmjs.com/package/sturnix";
const DESCRIPTION =
  "Task queue for coding agents. Create tasks on the web; Claude Code or Codex claims them through the API or the CLI, opens the PR and the merge completes them.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Sturnix · Task queue for coding agents" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Sturnix · Task queue for coding agents" },
      { property: "og:description", content: DESCRIPTION },
      { name: "theme-color", content: "#000000" },
    ],
    links: [
      { rel: "stylesheet", href: landingCss },
      { rel: "stylesheet", href: FONTS },
    ],
  }),
  component: Landing,
});

/**
 * Renders inline markers from the locale strings: `code`, **bold**, *accent* and {{slot}}.
 */
function rich(text: string, slots: Record<string, ReactNode> = {}, codeClass?: string) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\{\{\w+\}\})/g).map((part, i) => {
    if (!part) return null;
    if (part.startsWith("`")) {
      return (
        <code key={i} className={codeClass}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
    if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    if (part.startsWith("{{")) return <Fragment key={i}>{slots[part.slice(2, -2)]}</Fragment>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Landing() {
  const { locale } = useLocale();
  // Remount on locale change: the motion code mutates the demo nodes and must restart with new copy.
  return <LandingPage key={locale} locale={locale} />;
}

function LandingPage({ locale }: { locale: "pt" | "en" }) {
  const t = useT("index");
  const { setLocale } = useLocale();
  const rootRef = useRef<HTMLDivElement>(null);

  const states: Record<QueueState, string> = {
    pending: t("statePending"),
    in_progress: t("stateInProgress"),
    in_review: t("stateInReview"),
    completed: t("stateCompleted"),
  };

  useEffect(() => {
    const root = rootRef.current;
    const cleanup = initLanding(root, {
      states: {
        pending: t("statePending"),
        in_progress: t("stateInProgress"),
        in_review: t("stateInReview"),
        completed: t("stateCompleted"),
      },
      tasks: [
        { id: 1042, title: t("task1042"), system: "api" },
        { id: 1043, title: t("task1043"), system: "web" },
        { id: 1044, title: t("task1044"), system: "api" },
        { id: 1045, title: t("task1045"), system: "api" },
        { id: 1046, title: t("task1046"), system: "web" },
        { id: 1047, title: t("task1047"), system: "web" },
        { id: 1048, title: t("task1048"), system: "api" },
        { id: 1049, title: t("task1049"), system: "web" },
      ],
      merged: (pr) => t("merged", { pr }),
    });
    // The I18nProvider settles the visitor's locale after hydration; show the page once it matches.
    if (root && locale === detectLocale()) root.classList.add("sx-ready");
    return cleanup;
  }, [locale, t]);

  // Static first frame of the queue demo (server render, no JS, reduced motion).
  const queueFrame: { id: number; title: string; system: string; state: QueueState }[] = [
    { id: 1042, title: t("task1042"), system: "api", state: "in_review" },
    { id: 1043, title: t("task1043"), system: "web", state: "in_progress" },
    { id: 1044, title: t("task1044"), system: "api", state: "pending" },
    { id: 1041, title: t("task1046"), system: "web", state: "completed" },
  ];

  const steps = [
    { n: "01", title: t("step1Title"), note: t("step1Note") },
    { n: "02", title: t("step2Title"), note: t("step2Note") },
    { n: "03", title: t("step3Title"), note: t("step3Note") },
    { n: "04", title: t("step4Title"), note: t("step4Note") },
  ];

  const commands = [
    { cmd: "sturnix systems", what: t("cmdSystems") },
    { cmd: "sturnix list-pending", what: t("cmdPending") },
    { cmd: "sturnix claim <id> --agent claude-code", what: t("cmdClaim") },
    { cmd: "sturnix pull <id>", what: t("cmdPull") },
    { cmd: "sturnix output <id> --file PATH", what: t("cmdOutput") },
    { cmd: 'sturnix complete <id> --notes "..."', what: t("cmdComplete") },
  ];

  const sections = (
    <>
      <a href="#how-it-works">{t("navHow")}</a>
      <a href="#cli">{t("navCli")}</a>
      <a href="#signing">{t("navSigning")}</a>
    </>
  );

  return (
    <div className="sx sx-js" ref={rootRef}>
      <a className="sx-skip" href="#how-it-works">
        {t("skip")}
      </a>

      <header className="sx-topo">
        <div className="sx-wrap sx-topo__in">
          <a className="sx-marca" href="/">
            <img src="/sturnix-mark.svg" alt="Sturnix" width={22} height={24} />
            <span aria-hidden="true">Sturnix</span>
          </a>
          <nav className="sx-nav" aria-label={t("sections")}>
            {sections}
          </nav>
          <div className="sx-topo__acao">
            <details className="sx-menu" data-menu>
              <summary aria-label={t("sections")}>
                <span className="sx-menu__traco" aria-hidden="true" />
              </summary>
              <nav className="sx-menu__painel" aria-label={t("sectionsMobile")}>
                {sections}
              </nav>
            </details>
            <Link className="sx-btn sx-btn--acento sx-btn--p" to="/auth">
              {t("signIn")}
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="sx-hero" aria-labelledby="sx-h1">
          <canvas
            className="sx-pixels sx-pixels--hero"
            data-pixels
            data-cell="4"
            data-gap="2"
            data-max="0.34"
            data-chance="0.2"
            data-fade="radial 0.78 0 1.25 1.1"
            aria-hidden="true"
          />
          <div className="sx-wrap sx-hero__in">
            <div className="sx-hero__texto">
              <h1 id="sx-h1" className="sx-display">
                {rich(t("heroTitle"))}
              </h1>
              <p className="sx-hero__apoio">{t("heroLead")}</p>
              <div className="sx-hero__acoes">
                <Link className="sx-btn sx-btn--acento" to="/auth">
                  {t("signIn")}
                </Link>
                <a className="sx-link" href="#how-it-works">
                  {t("howLink")}
                </a>
              </div>
            </div>

            <figure className="sx-hero__demo sx-fila" data-fila aria-label={t("queueAria")}>
              <div className="sx-fila__cab">
                <span className="sx-rotulo">{t("queueLabel")}</span>
                <span className="sx-rotulo">claude-code · codex</span>
              </div>
              <ul className="sx-fila__lista" data-fila-lista>
                {queueFrame.map((task) => (
                  <li key={task.id} data-estado={task.state}>
                    <span className="sx-fila__id">#{task.id}</span>
                    <span className="sx-fila__titulo">
                      {task.title}
                      <span className="sx-fila__sis">{task.system}</span>
                    </span>
                    <span className="sx-estado">{states[task.state]}</span>
                  </li>
                ))}
              </ul>
              <div className="sx-fila__term" data-fila-term aria-hidden="true">
                <span className="sx-l sx-l--cmd">sturnix claim 1043 --agent codex</span>
                <span className="sx-l sx-l--cmd">sturnix complete 1042 --notes "PR #318"</span>
              </div>
            </figure>
          </div>
        </section>

        <div className="sx-marquee" aria-hidden="true">
          <div className="sx-marquee__trilho">
            {[0, 1].map((k) => (
              <span className="sx-marquee__grupo" key={k}>
                <span>{states.pending}</span>
                <span className="sx-seta">→</span>
                <i>{states.in_progress}</i>
                <span className="sx-seta">→</span>
                <span>{states.in_review}</span>
                <span className="sx-seta">→</span>
                <b>{states.completed}</b>
                <span className="sx-ponto">·</span>
                <span>{t("marqueeClosed")}</span>
                <span className="sx-ponto">·</span>
              </span>
            ))}
          </div>
        </div>

        <section className="sx-sec" id="how-it-works" aria-labelledby="sx-h-how">
          <div className="sx-wrap">
            <div className="sx-sec__cab">
              <h2 id="sx-h-how" data-reveal>
                {rich(t("howTitle"))}
              </h2>
              <p className="sx-sec__lead" data-reveal>
                {t("howLead")}
              </p>
            </div>
            <ol className="sx-passos">
              {steps.map((step) => (
                <li data-reveal key={step.n}>
                  <span className="sx-passos__t">
                    <span className="sx-passos__n">{step.n}</span>
                    {rich(step.title)}
                  </span>
                  <p className="sx-passos__nota">{rich(step.note)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="sx-sec" id="cli" aria-labelledby="sx-h-cli">
          <canvas
            className="sx-pixels sx-pixels--cli"
            data-pixels
            data-cell="3"
            data-gap="3"
            data-max="0.22"
            data-chance="0.12"
            data-fade="radial 1 1 0.9 0.9"
            aria-hidden="true"
          />
          <div className="sx-wrap">
            <div className="sx-sec__cab">
              <h2 id="sx-h-cli" data-reveal>
                {t("cliTitle")}
              </h2>
              <p className="sx-sec__lead" data-reveal>
                {rich(t("cliLead"), {}, "sx-code")}
              </p>
            </div>
            <div className="sx-cli">
              <div className="sx-term" data-terminal data-reveal>
                <div className="sx-term__cab">
                  <span>sturnix 0.13.5</span>
                  <span>·</span>
                  <span>MIT</span>
                  <span>·</span>
                  <span>Node 18+</span>
                </div>
                <div className="sx-term__corpo">
                  <span className="sx-term__l sx-term__l--cmd">npx sturnix login</span>
                  <span className="sx-term__l sx-term__l--saida">{t("termLogin")}</span>
                  <span className="sx-term__l sx-term__l--vazia" />
                  <span className="sx-term__l sx-term__l--cmd">npx sturnix init</span>
                  <span className="sx-term__l sx-term__l--saida">
                    <b>docs/STURNIX.md</b>
                    {"  "}
                    {t("termDocs")}
                  </span>
                  <span className="sx-term__l sx-term__l--saida">
                    <b>CLAUDE.md</b> / <b>AGENTS.md</b>
                    {"  "}
                    {t("termAgents")}
                  </span>
                  <span className="sx-term__l sx-term__l--saida">
                    <b>.env.local</b>
                    {"  "}
                    {t("termEnv")}
                  </span>
                  <span className="sx-term__l sx-term__l--saida">
                    <b>.sturnix/config.json</b>
                    {"  "}
                    {t("termConfig")}
                  </span>
                  <span className="sx-term__l sx-term__l--vazia" />
                  <span className="sx-term__l sx-term__l--cmd">npx sturnix@latest sync</span>
                  <span className="sx-term__l sx-term__l--saida">{t("termSync")}</span>
                  <span className="sx-term__cursor" aria-hidden="true" />
                </div>
              </div>
              <div>
                <p className="sx-rotulo" data-reveal>
                  {t("cliRuns")}
                </p>
                <ul className="sx-cmds">
                  {commands.map((c) => (
                    <li data-reveal key={c.cmd}>
                      <code>{c.cmd}</code>
                      <span>{c.what}</span>
                    </li>
                  ))}
                </ul>
                <p className="sx-sec__nota" style={{ marginTop: 20 }} data-reveal>
                  {rich(t("cliNote"), {
                    npm: (
                      <a className="sx-link" href={NPM_URL} rel="noopener">
                        {t("cliNpm")}
                      </a>
                    ),
                  })}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="sx-sec" id="signing" aria-labelledby="sx-h-sign">
          <div className="sx-wrap">
            <div className="sx-sec__cab">
              <h2 id="sx-h-sign" data-reveal>
                {rich(t("signTitle"))}
              </h2>
              <p className="sx-sec__lead" data-reveal>
                {t("signLead")}
              </p>
            </div>
            <div className="sx-assin">
              <p className="sx-assin__chave" data-reveal>
                Ed25519
              </p>
              <ol className="sx-assin__lista">
                {(["sign1", "sign2", "sign3", "sign4"] as const).map((key, i) => (
                  <li data-reveal key={key}>
                    <span className="sx-n">0{i + 1}</span>
                    <span>{rich(t(key))}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="sx-sec" id="platform" aria-labelledby="sx-h-plat">
          <div className="sx-wrap">
            <div className="sx-sec__cab">
              <h2 id="sx-h-plat" data-reveal>
                {t("platTitle")}
              </h2>
              <p className="sx-sec__lead" data-reveal>
                {t("platLead")}
              </p>
            </div>
            <div className="sx-grade">
              <div data-reveal>
                <h3>{t("deploysTitle")}</h3>
                <p>{t("deploys1")}</p>
                <p>{rich(t("deploys2"))}</p>
              </div>
              <div data-reveal>
                <h3>{t("orgsTitle")}</h3>
                <p>{t("orgs1")}</p>
                <ul>
                  <li>owner</li>
                  <li>admin</li>
                  <li>member</li>
                </ul>
              </div>
              <div data-reveal>
                <h3>{t("recordTitle")}</h3>
                <p>{t("record1")}</p>
                <p>{t("record2")}</p>
              </div>
              <div data-reveal>
                <h3>{t("insightsTitle")}</h3>
                <p>{t("insights1")}</p>
                <ul>
                  <li>Cmd+K</li>
                  <li>{t("chipPt")}</li>
                  <li>{t("chipEn")}</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="sx-fim" aria-labelledby="sx-h-end">
          <canvas
            className="sx-pixels sx-pixels--fim"
            data-pixels
            data-cell="4"
            data-gap="2"
            data-max="0.3"
            data-chance="0.16"
            data-fade="linear-up"
            aria-hidden="true"
          />
          <div className="sx-wrap sx-fim__in">
            <h2 id="sx-h-end" data-reveal>
              {t("endTitle")}
            </h2>
            <div className="sx-fim__lado">
              <p data-reveal>{t("endLead")}</p>
              <div data-reveal>
                <Link className="sx-btn sx-btn--acento sx-btn--g" to="/auth">
                  {t("signIn")}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="sx-rodape">
        <div className="sx-wrap sx-rodape__in">
          <span>© Sturnix</span>
          <div className="sx-rodape__lang" role="group" aria-label={t("language")}>
            <button type="button" aria-pressed={locale === "pt"} onClick={() => setLocale("pt")}>
              Português
            </button>
            <button type="button" aria-pressed={locale === "en"} onClick={() => setLocale("en")}>
              English
            </button>
          </div>
          <nav className="sx-rodape__links" aria-label={t("legal")}>
            <Link to="/privacy">{t("privacy")}</Link>
            <Link to="/eula">{t("terms")}</Link>
            <a href={NPM_URL} rel="noopener">
              npm
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
