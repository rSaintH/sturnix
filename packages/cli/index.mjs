#!/usr/bin/env node
// Workaegis CLI — plug a repository into the Workaegis task queue.
//
//   workaegis login            store your aq_... key globally (~/.config)
//   workaegis logout           remove the stored key
//   workaegis whoami           validate the key and list the org's systems
//   workaegis init             write docs/WORKAEGIS.md + block in CLAUDE.md/AGENTS.md + .env.local
//
// Zero dependencies. Requires Node >= 18 (native fetch).

import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stdout } from "node:process";

const DEFAULT_API_BASE = "https://udljbavgkwtikshrejei.supabase.co/functions/v1/agent-api";

// ---------- style ----------
const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
};
const ok = (s) => console.log(`${c.green("✓")} ${s}`);
const info = (s) => console.log(`${c.cyan("›")} ${s}`);
const warn = (s) => console.log(`${c.yellow("!")} ${s}`);
function die(msg) {
  console.error(`${c.red("✗")} ${msg}`);
  process.exit(1);
}

// ---------- global config ----------
function configDir() {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "workaegis");
}
function configPath() {
  return join(configDir(), "config.json");
}
function readConfig() {
  try {
    return JSON.parse(readFileSync(configPath(), "utf8"));
  } catch {
    return {};
  }
}
function writeConfig(cfg) {
  const dir = configDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2) + "\n");
  try {
    chmodSync(configPath(), 0o600);
  } catch {
    /* windows: no chmod */
  }
}

// Key precedence: flag > env > global config.
function resolveKey(flags) {
  return flags.key || process.env.WORKAEGIS_QUEUE_KEY || readConfig().queue_key || null;
}
function resolveApiBase(flags) {
  return (
    flags["api-base"] || process.env.WORKAEGIS_API_BASE || readConfig().api_base || DEFAULT_API_BASE
  );
}

// ---------- prompt ----------
async function ask(question, { secret = false } = {}) {
  if (!secret) {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true });
    const a = await rl.question(question);
    rl.close();
    return a.trim();
  }
  // Secret: output goes to a muted stream after printing the prompt, so what the
  // user types is not echoed.
  let muted = false;
  const muteable = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: stdin, output: muteable, terminal: true });
  stdout.write(question);
  muted = true;
  const a = await rl.question("");
  rl.close();
  stdout.write("\n");
  return a.trim();
}

// ---------- API ----------
async function apiGet(apiBase, path, key) {
  let res;
  try {
    res = await fetch(`${apiBase}${path}`, { headers: { "X-API-Key": key } });
  } catch (e) {
    die(`Network error calling ${apiBase}: ${e.message}`);
  }
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const err = body?.error || `HTTP ${res.status}`;
    if (res.status === 401) {
      die(`Invalid or revoked key (${err}). Run 'workaegis login' with a valid aq_... key.`);
    }
    die(`API error (${res.status}): ${err}`);
  }
  return body;
}

// ---------- file helpers ----------
function ensureLineInFile(path, lines) {
  // Make sure each entry in `lines` exists in the file (create it if missing).
  // Returns the lines that were actually added.
  let content = existsSync(path) ? readFileSync(path, "utf8") : "";
  const existing = new Set(content.split(/\r?\n/).map((l) => l.trim()));
  const toAdd = lines.filter((l) => !existing.has(l.trim()));
  if (toAdd.length === 0) return [];
  if (content.length && !content.endsWith("\n")) content += "\n";
  content += toAdd.join("\n") + "\n";
  writeFileSync(path, content);
  return toAdd;
}

function upsertEnvVar(path, name, value) {
  // Does not overwrite an existing non-empty value.
  let content = existsSync(path) ? readFileSync(path, "utf8") : "";
  const re = new RegExp(`^${name}=(.*)$`, "m");
  const m = content.match(re);
  if (m) {
    const current = m[1].trim();
    if (current && current !== '""' && current !== "''") return "kept"; // already has a value
    content = content.replace(re, `${name}=${value}`);
    writeFileSync(path, content);
    return "filled";
  }
  if (content.length && !content.endsWith("\n")) content += "\n";
  content += `${name}=${value}\n`;
  writeFileSync(path, content);
  return "added";
}

// Managed-region markers. An HTML comment is invisible in rendered markdown.
// What is BETWEEN them is replaced on every `init`; what is OUTSIDE is preserved.
const MARK_START = "<!-- workaegis:start -->";
const MARK_END = "<!-- workaegis:end -->";

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Insert or update a managed block delimited by the markers.
// Returns: "created" | "updated-noop" | "updated" | "appended" | "upgraded".
function upsertManagedBlock(path, inner, { header } = {}) {
  const wrapped = `${MARK_START}\n${inner.trimEnd()}\n${MARK_END}`;
  if (!existsSync(path)) {
    const head = header ? header.trimEnd() + "\n\n" : "";
    writeFileSync(path, head + wrapped + "\n");
    return "created";
  }
  let content = readFileSync(path, "utf8");

  // 1) Markers already present → replace the region.
  const regionRe = new RegExp(`${escapeRe(MARK_START)}[\\s\\S]*?${escapeRe(MARK_END)}`);
  if (regionRe.test(content)) {
    const next = content.replace(regionRe, wrapped);
    if (next === content) return "updated-noop";
    writeFileSync(path, next.endsWith("\n") ? next : next + "\n");
    return "updated";
  }

  // 2) Legacy install: bare "## Workaegis" block without markers → upgrade it by
  //    replacing from the heading up to the next heading of level <= 2 (or EOF).
  const legacyRe = /(^|\n)## Workaegis\b[\s\S]*?(?=\n#{1,2} |\s*$)/;
  if (legacyRe.test(content)) {
    const next = content.replace(legacyRe, (m, lead) => `${lead}${wrapped}`);
    writeFileSync(path, next.endsWith("\n") ? next : next + "\n");
    return "upgraded";
  }

  // 3) No block yet → append at the end.
  let out = content;
  if (out.length && !out.endsWith("\n")) out += "\n";
  out += "\n" + wrapped + "\n";
  writeFileSync(path, out);
  return "appended";
}

// ---------- commands ----------
async function cmdLogin(flags) {
  const apiBase = resolveApiBase(flags);
  let key = flags.key;
  if (!key) {
    console.log(c.dim(`Paste your queue key (aq_...). Generate one on the site's "API Keys" page.`));
    key = await ask("QUEUE_KEY: ", { secret: true });
  }
  if (!key) die("No key provided.");
  if (!key.startsWith("aq_")) warn("Keys usually start with 'aq_'. Continuing anyway.");

  // validate
  const data = await apiGet(apiBase, "/systems", key);
  const cfg = readConfig();
  cfg.queue_key = key;
  if (apiBase !== DEFAULT_API_BASE) cfg.api_base = apiBase;
  writeConfig(cfg);
  ok(`Key stored at ${c.dim(configPath())} (chmod 600).`);
  const n = data.systems?.length ?? 0;
  info(`Authenticated. ${n} system(s) accessible in this org.`);
}

function cmdLogout() {
  const cfg = readConfig();
  if (!cfg.queue_key) {
    info("No stored key.");
    return;
  }
  delete cfg.queue_key;
  writeConfig(cfg);
  ok("Key removed from global config.");
}

async function cmdWhoami(flags) {
  const key = resolveKey(flags);
  if (!key) die("No key. Run 'workaegis login' first.");
  const apiBase = resolveApiBase(flags);
  const data = await apiGet(apiBase, "/systems", key);
  ok(`Valid key. API: ${c.dim(apiBase)}`);
  const systems = data.systems ?? [];
  if (systems.length === 0) {
    info("No systems in this org yet.");
    return;
  }
  console.log(c.bold("\nOrg systems:"));
  for (const s of systems) {
    console.log(`  ${c.cyan(s.slug)}  ${c.dim("—")} ${s.name}  ${c.dim(`(${s.pending_tasks} pending)`)}`);
  }
}

async function pickSystem(apiBase, key, preferSlug) {
  const data = await apiGet(apiBase, "/systems", key);
  const systems = data.systems ?? [];
  if (preferSlug) {
    const found = systems.find((s) => s.slug === preferSlug);
    if (found) return found.slug;
    warn(`Slug "${preferSlug}" does not exist in this org. Pick from the list below.`);
  }
  if (systems.length === 0) {
    warn("No systems registered in the org. Using the placeholder <this-system-slug>.");
    warn("Register the system on the site and run 'workaegis init' again, or edit the slug by hand.");
    return null;
  }
  console.log(c.bold("\nAvailable systems:"));
  systems.forEach((s, i) => {
    console.log(`  ${c.cyan(String(i + 1))}) ${s.slug}  ${c.dim("—")} ${s.name}`);
  });
  const ans = await ask("\nNumber of this repo's system (Enter to skip): ");
  if (!ans) return null;
  const idx = parseInt(ans, 10) - 1;
  if (Number.isNaN(idx) || idx < 0 || idx >= systems.length) {
    warn("Invalid choice. Skipping (placeholder).");
    return null;
  }
  return systems[idx].slug;
}

async function cmdInit(flags) {
  const apiBase = resolveApiBase(flags);
  let key = resolveKey(flags);
  let keyFromPrompt = false;

  if (!key) {
    console.log(c.dim("No key found (not global, env, nor flag)."));
    key = await ask("Paste your QUEUE_KEY (aq_...): ", { secret: true });
    if (!key) die("No key, cannot continue. Run 'workaegis login'.");
    keyFromPrompt = true;
  }

  // Pick the system (or use the placeholder)
  const slug = await pickSystem(apiBase, key, flags.system);

  // Fetch the ready-made templates from the endpoint
  const q = slug ? `?system=${encodeURIComponent(slug)}` : "";
  const tpl = await apiGet(apiBase, `/setup-template${q}`, key);
  const files = tpl.files ?? {};
  const workaegisContent = files["docs/WORKAEGIS.md"];
  const claudeRefBlock = files["claude_ref"];
  if (!workaegisContent || !claudeRefBlock) die("Endpoint response missing the expected files.");

  const cwd = process.cwd();
  console.log(c.bold(`\nConfiguring ${c.dim(cwd)}\n`));

  const label = {
    created: "created",
    updated: "updated",
    "updated-noop": "already up to date — no change",
    appended: "block appended",
    upgraded: "migrated to markers + updated",
  };

  // 1) docs/WORKAEGIS.md — managed file (region between markers).
  const docPath = join(cwd, "docs", "WORKAEGIS.md");
  mkdirSync(dirname(docPath), { recursive: true });
  const rDoc = upsertManagedBlock(docPath, workaegisContent);
  const noopDoc = rDoc === "updated-noop";
  (noopDoc ? info : ok)(`docs/WORKAEGIS.md: ${label[rDoc]}.`);

  // 2) CLAUDE.md and AGENTS.md — short reference block (managed).
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const p = join(cwd, name);
    const r = upsertManagedBlock(p, claudeRefBlock, {
      header: `# ${name.replace(".md", "")}`,
    });
    (r === "updated-noop" ? info : ok)(`${name}: ${label[r]}.`);
  }

  // 3) .env.local — key variable (filled in if we have the key)
  const envPath = join(cwd, ".env.local");
  const envVal = key || "";
  const envRes = upsertEnvVar(envPath, "WORKAEGIS_QUEUE_KEY", envVal);
  if (envRes === "kept") info(".env.local: WORKAEGIS_QUEUE_KEY already set — kept.");
  else if (envRes === "filled") ok(".env.local: WORKAEGIS_QUEUE_KEY filled in.");
  else ok(".env.local: WORKAEGIS_QUEUE_KEY added.");
  if (apiBase !== DEFAULT_API_BASE) upsertEnvVar(envPath, "WORKAEGIS_API_BASE", apiBase);

  // 4) .gitignore — protect .env.local and the temporary attachments folder
  const giPath = join(cwd, ".gitignore");
  const added = ensureLineInFile(giPath, [".workaegis/", ".env.local"]);
  if (added.length) ok(`.gitignore: added ${added.join(", ")}.`);
  else info(".gitignore: already covers .workaegis/ and .env.local.");

  // Offer to store the key globally for the next repos
  if (keyFromPrompt && !readConfig().queue_key) {
    const save = await ask("\nStore this key globally for the next repos? [Y/n] ");
    if (!save || /^y|s/i.test(save)) {
      const cfg = readConfig();
      cfg.queue_key = key;
      if (apiBase !== DEFAULT_API_BASE) cfg.api_base = apiBase;
      writeConfig(cfg);
      ok(`Key stored at ${c.dim(configPath())}.`);
    }
  }

  console.log(c.green(c.bold("\n✓ Done.")) + " This repo is plugged into the Workaegis queue.");
  if (!slug) {
    warn("Edit docs/WORKAEGIS.md and replace <this-system-slug> with the real slug.");
  }
  console.log(
    c.dim(`Ask the agent: "check the site and do the pending tasks". It will follow docs/WORKAEGIS.md.`),
  );
}

// ---------- arg parsing ----------
function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { cmd: positional[0], flags };
}

function help() {
  console.log(`${c.bold("workaegis")} — plug a repository into the Workaegis task queue

${c.bold("Usage:")}
  workaegis login [--key aq_...]      Store your key globally (validated)
  workaegis logout                    Remove the stored key
  workaegis whoami                    Validate the key and list the org's systems
  workaegis init [options]            Configure the current repository

${c.bold("init options:")}
  --system <slug>    This repo's system slug (otherwise, lists systems to choose from)
  --key <aq_...>     Use this key (otherwise: env WORKAEGIS_QUEUE_KEY > global config)
  --api-base <url>   Override the API base

${c.bold("init writes (idempotent — run again to update):")}
  docs/WORKAEGIS.md            full flow (region between workaegis markers)
  CLAUDE.md / AGENTS.md        short block referencing docs/WORKAEGIS.md
  .env.local                   WORKAEGIS_QUEUE_KEY (filled in if logged in)
  .gitignore                   .workaegis/ and .env.local

Managed content lives between <!-- workaegis:start --> and <!-- workaegis:end -->.
Editing OUTSIDE the markers is safe; INSIDE is overwritten on the next init.
`);
}

// ---------- main ----------
const { cmd, flags } = parseArgs(process.argv.slice(2));
if (flags.help || flags.h) {
  help();
} else {
  switch (cmd) {
    case "login":
      await cmdLogin(flags);
      break;
    case "logout":
      cmdLogout();
      break;
    case "whoami":
      await cmdWhoami(flags);
      break;
    case "init":
    case undefined:
      await cmdInit(flags);
      break;
    default:
      warn(`Unknown command: ${cmd}`);
      help();
      process.exit(1);
  }
}
