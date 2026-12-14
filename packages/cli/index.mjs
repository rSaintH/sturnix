#!/usr/bin/env node
// Sturnix CLI — plug a repository into the Sturnix task queue.
//
//   sturnix login            store your aq_... key globally (~/.config)
//   sturnix logout           remove the stored key
//   sturnix whoami           validate the key and list the org's systems
//   sturnix init             write docs/STURNIX.md + block in CLAUDE.md/AGENTS.md + .env.local
//
// Zero dependencies. Requires Node >= 18 (native fetch).

import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { homedir } from "node:os";
import { join, dirname, resolve, relative } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stdout } from "node:process";

const DEFAULT_API_BASE = "https://sturnix.run/api";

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

// ---------- global + project config ----------
const PROJECT_CONFIG_DIR = ".sturnix";
const PROJECT_CONFIG_NAME = "config.json";

function configDir() {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "sturnix");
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

function findProjectRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    const hasMarker =
      existsSync(join(dir, PROJECT_CONFIG_DIR, PROJECT_CONFIG_NAME)) ||
      existsSync(join(dir, ".env.local")) ||
      existsSync(join(dir, "docs", "STURNIX.md")) ||
      existsSync(join(dir, ".git"));
    if (hasMarker) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

function projectConfigPath(root = findProjectRoot()) {
  return join(root, PROJECT_CONFIG_DIR, PROJECT_CONFIG_NAME);
}

function readProjectConfig(root = findProjectRoot()) {
  try {
    return JSON.parse(readFileSync(projectConfigPath(root), "utf8"));
  } catch {
    return {};
  }
}

function writeProjectConfig(cfg, root = findProjectRoot()) {
  const path = projectConfigPath(root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n");
  try {
    chmodSync(path, 0o600);
  } catch {
    /* windows: no chmod */
  }
}

function parseEnvValue(raw) {
  const value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value.replace(/\s+#.*$/, "").trim();
}

// Read only Sturnix's own variables. Never import unrelated project secrets.
function readProjectEnv(root = findProjectRoot()) {
  const path = join(root, ".env.local");
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?(STURNIX_[A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match) values[match[1]] = parseEnvValue(match[2]);
  }
  return values;
}

function globalKeys(cfg = readConfig()) {
  return Array.isArray(cfg.keys)
    ? cfg.keys.filter(
        (entry) =>
          entry &&
          typeof entry.org_id === "string" &&
          typeof entry.org_slug === "string" &&
          typeof entry.queue_key === "string",
      )
    : [];
}

function findKeyEntry(selector, cfg = readConfig()) {
  if (!selector) return null;
  const wanted = String(selector).trim().toLowerCase();
  const matches = globalKeys(cfg).filter(
    (entry) =>
      entry.org_id.toLowerCase() === wanted ||
      entry.org_slug.toLowerCase() === wanted ||
      entry.org_name?.toLowerCase() === wanted,
  );
  if (matches.length > 1) {
    die(`Organization selector "${selector}" is ambiguous. Use its slug or id.`);
  }
  return matches[0] ?? null;
}

function resolveCredential(flags) {
  const root = findProjectRoot();
  const projectEnv = readProjectEnv(root);
  const projectCfg = readProjectConfig(root);
  const cfg = readConfig();
  const keys = globalKeys(cfg);

  if (flags.key) {
    return { key: String(flags.key), source: "--key", entry: null, root };
  }
  if (process.env.STURNIX_QUEUE_KEY) {
    return {
      key: process.env.STURNIX_QUEUE_KEY,
      source: "environment STURNIX_QUEUE_KEY",
      entry: null,
      root,
    };
  }
  // Backward compatibility for projects initialized before the global keyring.
  if (projectEnv.STURNIX_QUEUE_KEY) {
    return {
      key: projectEnv.STURNIX_QUEUE_KEY,
      source: `${join(root, ".env.local")} (legacy key)`,
      entry: null,
      root,
    };
  }

  const pinnedOrgId = process.env.STURNIX_ORG_ID || projectCfg.org_id || projectEnv.STURNIX_ORG_ID;
  if (pinnedOrgId) {
    const entry = keys.find((candidate) => candidate.org_id === pinnedOrgId);
    if (!entry) {
      die(
        `This project is pinned to organization ${pinnedOrgId}, but its key is not in the global keyring. Run 'sturnix keys add --key aq_...'.`,
      );
    }
    return {
      key: entry.queue_key,
      source: process.env.STURNIX_ORG_ID
        ? "global key selected by environment STURNIX_ORG_ID"
        : "global key selected by project",
      entry,
      root,
    };
  }

  if (cfg.active_org_id) {
    const entry = keys.find((candidate) => candidate.org_id === cfg.active_org_id);
    if (entry) {
      return { key: entry.queue_key, source: "global active key", entry, root };
    }
  }
  if (keys.length === 1) {
    return { key: keys[0].queue_key, source: "only global key", entry: keys[0], root };
  }
  if (cfg.queue_key) {
    return { key: cfg.queue_key, source: "legacy global key", entry: null, root };
  }
  if (keys.length > 1) {
    die("No active organization. Run 'sturnix keys use <org-slug>'.");
  }
  return { key: null, source: null, entry: null, root };
}

// Key precedence: flag > exported env > legacy project key > project org >
// global active key > the only global key > legacy global config.
function resolveKey(flags) {
  return resolveCredential(flags).key;
}

function resolveApiBase(flags) {
  const projectEnv = readProjectEnv();
  return (
    flags["api-base"] ||
    process.env.STURNIX_API_BASE ||
    projectEnv.STURNIX_API_BASE ||
    readConfig().api_base ||
    DEFAULT_API_BASE
  );
}

function resolveSystem(flags, { legacyDocs = true } = {}) {
  const root = findProjectRoot();
  if (flags.system) return { slug: String(flags.system), source: "--system", root };
  if (process.env.STURNIX_SYSTEM_SLUG) {
    return {
      slug: process.env.STURNIX_SYSTEM_SLUG,
      source: "environment STURNIX_SYSTEM_SLUG",
      root,
    };
  }
  const projectEnv = readProjectEnv(root);
  if (projectEnv.STURNIX_SYSTEM_SLUG) {
    return {
      slug: projectEnv.STURNIX_SYSTEM_SLUG,
      source: join(root, ".env.local"),
      root,
    };
  }
  if (legacyDocs) {
    const docPath = join(root, "docs", "STURNIX.md");
    if (existsSync(docPath)) {
      const match = readFileSync(docPath, "utf8").match(/SYSTEM_SLUG:\s*(\S+)/);
      if (match && match[1] !== "<this-system-slug>") {
        return { slug: match[1], source: "legacy docs/STURNIX.md", root };
      }
    }
  }
  return { slug: null, source: null, root };
}

function maskKey(key) {
  if (!key) return "";
  const suffix = key.slice(-4);
  return `${key.slice(0, Math.min(3, key.length))}…${suffix}`;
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
// Low-level request. Returns { ok, status, body }; never throws on HTTP errors.
async function apiRequest(method, apiBase, path, key, jsonBody) {
  const opts = { method, headers: { "X-API-Key": key } };
  if (jsonBody !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(jsonBody);
  }
  let res;
  try {
    res = await fetch(`${apiBase}${path}`, opts);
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
  return { ok: res.ok, status: res.status, body };
}

// GET that dies on error — used by login/whoami/init internals.
async function apiGet(apiBase, path, key) {
  const { ok, status, body } = await apiRequest("GET", apiBase, path, key);
  if (!ok) {
    const err = body?.error || `HTTP ${status}`;
    if (status === 401) {
      die(`Invalid or revoked key (${err}). Run 'sturnix login' with a valid aq_... key.`);
    }
    die(`API error (${status}): ${err}`);
  }
  return body;
}

async function identifyKey(apiBase, key) {
  const data = await apiGet(apiBase, "/whoami", key);
  const org = data?.organization;
  if (!org?.id || !org?.slug || !org?.name) {
    die("API response from /whoami is missing organization identity.");
  }
  return {
    org_id: String(org.id),
    org_slug: String(org.slug),
    org_name: String(org.name),
    api_key_id: data?.api_key?.id ? String(data.api_key.id) : null,
  };
}

function storeGlobalKey(key, identity, apiBase, { activate = true } = {}) {
  const cfg = readConfig();
  const keys = globalKeys(cfg).filter((entry) => entry.org_id !== identity.org_id);
  keys.push({
    ...identity,
    queue_key: key,
  });
  cfg.version = 2;
  cfg.keys = keys;
  if (activate || !cfg.active_org_id || keys.length === 1) {
    cfg.active_org_id = identity.org_id;
  }
  delete cfg.queue_key;
  if (apiBase !== DEFAULT_API_BASE) cfg.api_base = apiBase;
  writeConfig(cfg);
  return cfg;
}

async function migrateLegacyGlobalKey(flags) {
  const cfg = readConfig();
  if (!cfg.queue_key) return false;
  const apiBase = resolveApiBase(flags);
  const { ok, body } = await apiRequest("GET", apiBase, "/whoami", cfg.queue_key);
  if (!ok || !body?.organization?.id) return false;
  const identity = {
    org_id: String(body.organization.id),
    org_slug: String(body.organization.slug),
    org_name: String(body.organization.name),
    api_key_id: body?.api_key?.id ? String(body.api_key.id) : null,
  };
  storeGlobalKey(cfg.queue_key, identity, apiBase, { activate: true });
  return true;
}

// Resolve the key or die with a helpful message (used by API subcommands).
function requireKey(flags) {
  const key = resolveKey(flags);
  if (!key) die("No key. Run 'sturnix login' first (or pass --key / set STURNIX_QUEUE_KEY).");
  return key;
}

// Run an API call for a subcommand: prints the JSON body to stdout and sets a
// non-zero exit code on HTTP error, so agents can always parse stdout.
async function emit(method, path, flags, jsonBody) {
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const { ok, status, body } = await apiRequest(method, apiBase, path, key, jsonBody);
  process.stdout.write(JSON.stringify(body, null, 2) + "\n");
  if (!ok) {
    process.exitCode = status === 409 ? 3 : status === 404 ? 4 : 1;
  }
  return { ok, status, body };
}

function requireId(id, what = "task id") {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) die(`Missing or invalid ${what} (expected a UUID).`);
  return id;
}

// Collect the optional completion metrics from flags into a body object.
function completionBody(flags) {
  const b = {};
  if (flags.notes != null) b.result_notes = String(flags.notes);
  if (flags["pr-url"] != null) b.pr_url = String(flags["pr-url"]);
  if (flags.branch != null) b.branch = String(flags.branch);
  if (flags.commit != null) b.commit_sha = String(flags.commit);
  if (flags["diff-stat"] != null) b.git_diff_stat = String(flags["diff-stat"]);
  if (flags.model != null) b.model = String(flags.model);
  if (flags.effort != null) b.reasoning_effort = String(flags.effort);
  if (flags.duration != null) b.duration_seconds = Number(flags.duration);
  if (flags.tokens != null) b.tokens_used = Number(flags.tokens);
  if (flags.files != null) {
    b.files_touched = String(flags.files)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return b;
}

// Current repo HEAD (full SHA), or null if not a git repo. Best-effort.
function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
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

function upsertEnvVar(path, name, value, { overwrite = false } = {}) {
  let content = existsSync(path) ? readFileSync(path, "utf8") : "";
  const re = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`, "m");
  const m = content.match(re);
  if (m) {
    const current = m[1].trim();
    if (!overwrite && current && current !== '""' && current !== "''") return "kept";
    if (parseEnvValue(current) === String(value)) return "kept";
    content = content.replace(re, `${name}=${value}`);
    writeFileSync(path, content);
    return current ? "updated" : "filled";
  }
  if (content.length && !content.endsWith("\n")) content += "\n";
  content += `${name}=${value}\n`;
  writeFileSync(path, content);
  return "added";
}

function removeEnvVar(path, name) {
  if (!existsSync(path)) return false;
  const content = readFileSync(path, "utf8");
  const re = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=.*(?:\\r?\\n|$)`, "m");
  if (!re.test(content)) return false;
  writeFileSync(path, content.replace(re, ""));
  return true;
}

function ensureProjectIgnored(root) {
  const giPath = join(root, ".gitignore");
  return ensureLineInFile(giPath, [".sturnix/", ".env.local"]);
}

function writeProjectContext(
  identity,
  { systemSlug = undefined, apiBase, root = findProjectRoot() } = {},
) {
  const localCfg = readProjectConfig(root);
  localCfg.org_id = identity.org_id;
  writeProjectConfig(localCfg, root);

  const envPath = join(root, ".env.local");
  upsertEnvVar(envPath, "STURNIX_ORG_ID", identity.org_id, { overwrite: true });
  if (systemSlug !== undefined && systemSlug !== null) {
    upsertEnvVar(envPath, "STURNIX_SYSTEM_SLUG", systemSlug, { overwrite: true });
  } else if (systemSlug === null) {
    removeEnvVar(envPath, "STURNIX_SYSTEM_SLUG");
  }
  if (apiBase && apiBase !== DEFAULT_API_BASE) {
    upsertEnvVar(envPath, "STURNIX_API_BASE", apiBase, { overwrite: true });
  }
  // Old CLI versions copied the secret into every repository. Once the key is
  // in the global keyring, the org id is enough to select it.
  removeEnvVar(envPath, "STURNIX_QUEUE_KEY");
  ensureProjectIgnored(root);
  return { root, envPath, configPath: projectConfigPath(root) };
}

// Managed-region markers. An HTML comment is invisible in rendered markdown.
// What is BETWEEN them is replaced on every `init`; what is OUTSIDE is preserved.
const MARK_START = "<!-- sturnix:start -->";
const MARK_END = "<!-- sturnix:end -->";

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

  // 2) Legacy install: bare "## Sturnix" block without markers → upgrade it by
  //    replacing from the heading up to the next heading of level <= 2 (or EOF).
  const legacyRe = /(^|\n)## Sturnix\b[\s\S]*?(?=\n#{1,2} |\s*$)/;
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
async function readKeyFromFlagsOrPrompt(flags) {
  let key = flags.key;
  if (!key) {
    console.log(
      c.dim(`Paste your queue key (aq_...). Generate one on the site's "API Keys" page.`),
    );
    key = await ask("QUEUE_KEY: ", { secret: true });
  }
  if (!key) die("No key provided.");
  if (!key.startsWith("aq_")) warn("Keys usually start with 'aq_'. Continuing anyway.");
  return String(key);
}

async function cmdKeysAdd(flags) {
  const apiBase = resolveApiBase(flags);
  const key = await readKeyFromFlagsOrPrompt(flags);
  const identity = await identifyKey(apiBase, key);
  storeGlobalKey(key, identity, apiBase, { activate: true });
  ok(
    `Added organization ${c.bold(identity.org_name)} (${identity.org_slug}); now active globally.`,
  );
  info(`Key ${maskKey(key)} stored at ${c.dim(configPath())} (chmod 600).`);
}

async function cmdLogin(flags) {
  await cmdKeysAdd(flags);
}

function cmdKeysList() {
  const cfg = readConfig();
  const keys = globalKeys(cfg);
  if (keys.length === 0) {
    info("No keys stored. Run 'sturnix keys add --key aq_...'.");
    return;
  }
  console.log(c.bold("Stored organization keys:"));
  for (const entry of keys) {
    const active = entry.org_id === cfg.active_org_id ? "*" : " ";
    console.log(
      `${active} ${entry.org_slug.padEnd(20)} ${maskKey(entry.queue_key).padEnd(10)} ${c.dim(entry.org_name)}`,
    );
  }
}

function requireKeyEntry(selector) {
  if (!selector) die("Missing organization. Usage: sturnix keys use <org-slug>");
  const entry = findKeyEntry(selector);
  if (!entry) {
    die(`No stored key for "${selector}". Run 'sturnix keys list' to see organizations.`);
  }
  return entry;
}

function cmdKeysUse(flags, selector) {
  const entry = requireKeyEntry(selector);
  if (flags.local) {
    const paths = writeProjectContext(entry);
    ok(`This project now uses ${c.bold(entry.org_name)} (${entry.org_slug}).`);
    info(`Project context written to ${c.dim(paths.configPath)} and ${c.dim(paths.envPath)}.`);
    return;
  }
  const cfg = readConfig();
  cfg.version = 2;
  cfg.active_org_id = entry.org_id;
  writeConfig(cfg);
  ok(`Active organization: ${c.bold(entry.org_name)} (${entry.org_slug}).`);
}

async function cmdKeysCurrent(flags) {
  const credential = resolveCredential(flags);
  if (!credential.key) {
    die("No key. Run 'sturnix keys add --key aq_...' first.");
  }
  const identity = await identifyKey(resolveApiBase(flags), credential.key);
  console.log(`Organization: ${c.bold(identity.org_name)} (${identity.org_slug})`);
  console.log(`Credential: ${credential.source}`);
  console.log(`API key: ${maskKey(credential.key)}`);
}

function removeStoredKey(selector) {
  const cfg = readConfig();
  const entry = requireKeyEntry(selector);
  const remaining = globalKeys(cfg).filter((candidate) => candidate.org_id !== entry.org_id);
  cfg.version = 2;
  cfg.keys = remaining;
  if (cfg.active_org_id === entry.org_id) {
    if (remaining.length > 0) cfg.active_org_id = remaining[0].org_id;
    else delete cfg.active_org_id;
  }
  delete cfg.queue_key;
  writeConfig(cfg);
  ok(`Removed key for ${c.bold(entry.org_name)} (${entry.org_slug}).`);
  if (remaining.length > 0 && cfg.active_org_id) {
    const active = remaining.find((candidate) => candidate.org_id === cfg.active_org_id);
    if (active) info(`Active organization: ${active.org_name} (${active.org_slug}).`);
  }
}

function cmdKeysRemove(selector) {
  if (!selector) die("Missing organization. Usage: sturnix keys remove <org-slug>");
  removeStoredKey(selector);
}

function cmdLogout() {
  const cfg = readConfig();
  const keys = globalKeys(cfg);
  if (keys.length === 0 && !cfg.queue_key) {
    info("No stored key.");
    return;
  }
  if (keys.length === 0) {
    delete cfg.queue_key;
    writeConfig(cfg);
    ok("Legacy key removed from global config.");
    return;
  }
  const active = keys.find((entry) => entry.org_id === cfg.active_org_id) ?? keys[0];
  removeStoredKey(active.org_id);
}

async function cmdWhoami(flags) {
  const credential = resolveCredential(flags);
  if (!credential.key) die("No key. Run 'sturnix keys add --key aq_...' first.");
  const apiBase = resolveApiBase(flags);
  const identity = await identifyKey(apiBase, credential.key);
  const data = await apiGet(apiBase, "/systems", credential.key);
  const configuredSystem = resolveSystem(flags);
  console.log(`Organization: ${c.bold(identity.org_name)} (${identity.org_slug})`);
  console.log(`Credential: ${credential.source}`);
  console.log(`API key: ${maskKey(credential.key)}`);
  console.log(`API: ${apiBase}`);
  if (configuredSystem.slug) {
    const exists = (data.systems ?? []).some((system) => system.slug === configuredSystem.slug);
    console.log(
      `System: ${configuredSystem.slug} (${configuredSystem.source})${exists ? "" : " — not found in this organization"}`,
    );
  }
  const systems = data.systems ?? [];
  if (systems.length === 0) {
    info("No systems in this org yet.");
    return;
  }
  console.log(c.bold("\nOrg systems:"));
  for (const s of systems) {
    console.log(
      `  ${c.cyan(s.slug)}  ${c.dim("—")} ${s.name}  ${c.dim(`(${s.pending_tasks} pending)`)}`,
    );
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
    warn("Register the system on the site and run 'sturnix init' again, or edit the slug by hand.");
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
  let credential = resolveCredential(flags);

  if (!credential.key) {
    console.log(c.dim("No key found (not global, env, project, nor flag)."));
    const key = await readKeyFromFlagsOrPrompt(flags);
    credential = { key, source: "interactive input", entry: null, root: findProjectRoot() };
  }

  const identity = await identifyKey(apiBase, credential.key);
  storeGlobalKey(credential.key, identity, apiBase, { activate: true });

  // Pick the system (or use the placeholder)
  const configuredSystem = resolveSystem(flags);
  const slug = await pickSystem(apiBase, credential.key, configuredSystem.slug);

  // Fetch the ready-made templates from the endpoint
  const setupParams = new URLSearchParams({ project_config: "v2" });
  if (slug) setupParams.set("system", slug);
  const tpl = await apiGet(apiBase, `/setup-template?${setupParams.toString()}`, credential.key);
  const files = tpl.files ?? {};
  const sturnixContent = files["docs/STURNIX.md"];
  const claudeRefBlock = files["claude_ref"];
  if (!sturnixContent || !claudeRefBlock) die("Endpoint response missing the expected files.");

  const cwd = process.cwd();
  console.log(c.bold(`\nConfiguring ${c.dim(cwd)}\n`));

  const label = {
    created: "created",
    updated: "updated",
    "updated-noop": "already up to date — no change",
    appended: "block appended",
    upgraded: "migrated to markers + updated",
  };

  // 1) docs/STURNIX.md — managed file (region between markers).
  const docPath = join(cwd, "docs", "STURNIX.md");
  mkdirSync(dirname(docPath), { recursive: true });
  const rDoc = upsertManagedBlock(docPath, sturnixContent);
  const noopDoc = rDoc === "updated-noop";
  (noopDoc ? info : ok)(`docs/STURNIX.md: ${label[rDoc]}.`);

  // 2) CLAUDE.md and AGENTS.md — short reference block (managed).
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const p = join(cwd, name);
    const r = upsertManagedBlock(p, claudeRefBlock, {
      header: `# ${name.replace(".md", "")}`,
    });
    (r === "updated-noop" ? info : ok)(`${name}: ${label[r]}.`);
  }

  // 3) Project context — no secret is duplicated into the repository.
  writeProjectContext(identity, { systemSlug: slug, apiBase, root: cwd });
  ok(`.env.local: STURNIX_ORG_ID${slug ? " and STURNIX_SYSTEM_SLUG" : ""} configured.`);
  ok(`.sturnix/config.json: organization pinned to ${identity.org_slug}.`);

  // 4) .gitignore — protect local configuration and temporary attachments.
  const added = ensureProjectIgnored(cwd);
  if (added.length) ok(`.gitignore: added ${added.join(", ")}.`);
  else info(".gitignore: already covers .sturnix/ and .env.local.");
  info(`Organization key stored globally at ${c.dim(configPath())}; project files contain no key.`);

  console.log(c.green(c.bold("\n✓ Done.")) + " This repo is plugged into the Sturnix queue.");
  if (!slug) {
    warn("No system configured. Run 'sturnix init --system <slug>' after registering it.");
  }
  console.log(
    c.dim(
      `Ask the agent: "check the site and do the pending tasks". It will follow docs/STURNIX.md.`,
    ),
  );
}

// Refresh the managed docs and migrate legacy project context into .env.local.
// Non-interactive and meant to run at the start of every queue session.
async function cmdSync(flags) {
  const apiBase = resolveApiBase(flags);
  const credential = resolveCredential(flags);
  if (!credential.key) die("No key. Run 'sturnix keys add --key aq_...' first.");
  const key = credential.key;
  // Slug precedence: --system > exported env > .env.local > legacy docs.
  const configuredSystem = resolveSystem(flags);
  const slug = configuredSystem.slug;
  const root = configuredSystem.root;
  const docPath = join(root, "docs", "STURNIX.md");

  const setupParams = new URLSearchParams({ project_config: "v2" });
  if (slug) setupParams.set("system", slug);
  const tpl = await apiGet(apiBase, `/setup-template?${setupParams.toString()}`, key);
  if (slug && tpl.system_matched === false) {
    die(
      `System "${slug}" does not exist in the selected organization. Run 'sturnix init --system <slug>' to reconfigure this project.`,
    );
  }
  const files = tpl.files ?? {};
  const sturnixContent = files["docs/STURNIX.md"];
  const claudeRefBlock = files["claude_ref"];
  if (!sturnixContent || !claudeRefBlock) die("Endpoint response missing the expected files.");

  const label = {
    created: "created",
    updated: "updated",
    "updated-noop": "already up to date",
    appended: "block appended",
    upgraded: "migrated to markers + updated",
  };

  mkdirSync(dirname(docPath), { recursive: true });
  const rDoc = upsertManagedBlock(docPath, sturnixContent);
  (rDoc === "updated-noop" ? info : ok)(`docs/STURNIX.md: ${label[rDoc]}.`);

  // Only refresh CLAUDE.md/AGENTS.md if they already exist — sync never creates them
  // (that's init's job). Keeps sync purely a docs refresh.
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const p = join(root, name);
    if (!existsSync(p)) continue;
    const r = upsertManagedBlock(p, claudeRefBlock, { header: `# ${name.replace(".md", "")}` });
    (r === "updated-noop" ? info : ok)(`${name}: ${label[r]}.`);
  }

  const identity = await identifyKey(apiBase, key);
  storeGlobalKey(key, identity, apiBase, { activate: credential.source === "legacy global key" });
  writeProjectContext(identity, { systemSlug: slug, apiBase, root });
  if (configuredSystem.source === "legacy docs/STURNIX.md") {
    ok(`Migrated system ${slug} from docs/STURNIX.md to .env.local.`);
  }

  if (!slug) {
    warn(
      "No system slug found. Run 'sturnix init --system <slug>' once to configure this project.",
    );
  }
}

// ---------- API subcommands (agent-facing) ----------
async function cmdSystems(flags) {
  await emit("GET", "/systems", flags);
}

function pickFields(value, fields) {
  if (!value || typeof value !== "object") return {};
  const out = {};
  for (const field of fields) {
    if (Object.hasOwn(value, field)) out[field] = value[field];
  }
  return out;
}

function sanitizeTaskSummary(task) {
  return pickFields(task, [
    "id",
    "status",
    "priority",
    "system_slug",
    "created_at",
    "has_attachments",
    "is_signed",
    "requires_signed_task",
  ]);
}

function sanitizeTaskDetail(task) {
  const safe = pickFields(task, [
    "id",
    "status",
    "priority",
    "pr_url",
    "branch",
    "base_commit_sha",
    "created_at",
    "started_at",
    "completed_at",
    "org_id",
    "system_id",
    "is_signed",
    "content_access",
  ]);
  safe.systems = pickFields(task?.systems, ["slug", "repo", "require_pr", "require_signed_task"]);
  if (Array.isArray(task?.attachments)) {
    safe.attachment_count = task.attachments.length;
  }
  return safe;
}

function emitResult({ ok, status, body }, safeBody = body) {
  process.stdout.write(JSON.stringify(ok ? safeBody : body, null, 2) + "\n");
  if (!ok) {
    process.exitCode = status === 409 ? 3 : status === 404 ? 4 : 1;
  }
}

async function cmdTasks(flags) {
  const status = flags.status ? String(flags.status) : "pending";
  const qs = new URLSearchParams({ status });
  const configuredSystem = flags["all-systems"] ? { slug: null } : resolveSystem(flags);
  if (configuredSystem.slug) qs.set("system", configuredSystem.slug);
  const key = requireKey(flags);
  const result = await apiRequest("GET", resolveApiBase(flags), `/tasks?${qs.toString()}`, key);
  const tasks = Array.isArray(result.body?.tasks) ? result.body.tasks.map(sanitizeTaskSummary) : [];
  emitResult(result, { tasks });
}

async function cmdTask(flags, id) {
  requireId(id);
  const key = requireKey(flags);
  const result = await apiRequest("GET", resolveApiBase(flags), `/tasks/${id}`, key);
  emitResult(result, { task: sanitizeTaskDetail(result.body?.task) });
}

// Create a task in the queue. The server always creates it as
// awaiting_approval: a human reviews, signs and approves it in the UI before
// any agent can claim it. Output never echoes the title or prompt.
async function cmdCreate(flags) {
  const title = flags.title != null && flags.title !== true ? String(flags.title).trim() : "";
  if (!title) die('Missing --title "...".');
  let prompt = "";
  if (flags["prompt-file"] != null && flags["prompt-file"] !== true) {
    const file = String(flags["prompt-file"]);
    if (file === "-") {
      prompt = readFileSync(0, "utf8");
    } else {
      if (!existsSync(file)) die(`File not found: ${file}`);
      prompt = readFileSync(file, "utf8");
    }
  } else if (flags.prompt != null && flags.prompt !== true) {
    prompt = String(flags.prompt);
  }
  prompt = prompt.trim();
  if (!prompt) die('Missing prompt: pass --prompt "..." or --prompt-file PATH (- for stdin).');
  const body = { title, prompt };
  if (flags.priority != null) {
    const priority = Number(flags.priority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 10) {
      die("--priority must be an integer from 0 to 10.");
    }
    body.priority = priority;
  }
  const system = resolveSystem(flags);
  if (!system.slug) {
    die("No system. Pass --system <slug> or run 'sturnix init' in the project first.");
  }
  body.system = system.slug;
  const key = requireKey(flags);
  const result = await apiRequest("POST", resolveApiBase(flags), "/tasks", key, body);
  emitResult(result, {
    task: pickFields(result.body?.task, [
      "id",
      "status",
      "priority",
      "system_slug",
      "created_at",
      "requires_signed_task",
      "review_url",
    ]),
  });
}

// Delete a task that has not started yet (awaiting_approval or pending).
async function cmdDelete(flags, id) {
  requireId(id);
  const key = requireKey(flags);
  const result = await apiRequest("DELETE", resolveApiBase(flags), `/tasks/${id}`, key);
  emitResult(result, { ok: true, deleted: pickFields(result.body?.deleted, ["id", "status"]) });
}

// ---------- assinatura de prompt ----------
// Arquivo com as públicas autorizadas, fixado na branch padrão por uma ação
// autenticada do desenvolvedor no painel.
const TRUSTED_KEYS_FILE = "sturnix.trusted-keys.json";

function gitRoot() {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function readTrustedKeys() {
  const root = gitRoot();
  if (!root) return { error: "repository_not_found" };
  const path = join(root, TRUSTED_KEYS_FILE);
  const repoPath = relative(root, path).replaceAll("\\", "/");
  try {
    // The worktree is controlled by the agent. Only accept a file already in
    // HEAD and reject local/staged edits. The API independently verifies the
    // same pin from GitHub's default branch before it releases the prompt.
    execFileSync("git", ["ls-files", "--error-unmatch", "--", repoPath], {
      cwd: root,
      stdio: "ignore",
    });
    execFileSync("git", ["diff", "--quiet", "HEAD", "--", repoPath], {
      cwd: root,
      stdio: "ignore",
    });
    const committed = execFileSync("git", ["show", `HEAD:${repoPath}`], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const doc = JSON.parse(committed);
    const map = new Map();
    for (const k of doc.keys ?? []) map.set(k.key_id, k);
    // Lista de não-confiáveis (chaves comprometidas). Distrust vence: se a key
    // estiver aqui, o claim é recusado mesmo que também esteja em keys.
    const untrusted = new Set(doc.untrusted ?? []);
    return { map, untrusted, path };
  } catch {
    return {
      error: existsSync(path) ? "trusted_keys_not_approved" : "trusted_keys_missing",
      path,
    };
  }
}

// Payload canônico assinado — DEVE bater byte a byte com o do navegador.
function canonicalPayload(task) {
  return JSON.stringify([
    "sturnix-task-v1",
    task.org_id,
    task.system_id,
    task.title,
    task.sig_nonce,
    task.prompt,
  ]);
}

// Verifica a assinatura da task contra as públicas fixadas no repo.
// Retorna { ok: boolean, reason?: string }.
function verifyTaskSignature(task) {
  const requireSigned = task?.systems?.require_signed_task === true;

  if (!task?.prompt_sig) {
    if (requireSigned) {
      return { ok: false, reason: "system requires a signed task, but this task is unsigned" };
    }
    return { ok: true, reason: "unsigned task allowed (system does not require signing)" };
  }

  const trusted = readTrustedKeys();
  if (trusted.error) {
    return {
      ok: false,
      error: "trusted_keys_developer_action_required",
      reason:
        `${TRUSTED_KEYS_FILE} is missing, uncommitted, or locally modified. ` +
        "Developer action required: an organization admin must use 'Sync keys' in Sturnix " +
        "Security, complete the organization's configured sync flow, then update this checkout " +
        "from the default branch. Agents must never create, modify, stage, or commit this file " +
        "themselves.",
    };
  }
  // Distrust vence: chave comprometida é recusada mesmo se ainda estiver em keys.
  if (trusted.untrusted.has(task.signer_key_id)) {
    return {
      ok: false,
      reason: `signer key ${task.signer_key_id} is marked COMPROMISED (untrusted) in ${TRUSTED_KEYS_FILE}`,
    };
  }
  const entry = trusted.map.get(task.signer_key_id);
  if (!entry) {
    return { ok: false, reason: `signer key ${task.signer_key_id} is not in ${TRUSTED_KEYS_FILE}` };
  }
  try {
    const pub = createPublicKey({
      key: Buffer.from(entry.public_key, "base64"),
      format: "der",
      type: "spki",
    });
    const good = cryptoVerify(
      null,
      Buffer.from(canonicalPayload(task), "utf8"),
      pub,
      Buffer.from(task.prompt_sig, "base64"),
    );
    return good
      ? { ok: true, reason: `valid signature by ${entry.email ?? task.signer_key_id}` }
      : { ok: false, reason: "signature does not match the prompt (tampered or wrong key)" };
  } catch (e) {
    return { ok: false, reason: `signature check error: ${e.message}` };
  }
}

async function cmdClaim(flags, id) {
  requireId(id);
  if (flags["no-verify"]) {
    die(
      "--no-verify was removed for security. Signature verification cannot be bypassed; " +
        "ask a developer to sync the repository trusted keys from Sturnix Security.",
    );
  }
  const agent = flags.agent ? String(flags.agent) : "claude-code";
  // Base para rewind: HEAD atual do repo. Explícito via --base, senão auto do git.
  const base = flags.base != null ? String(flags.base) : gitHead();
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const body = { agent_name: agent };
  if (base) body.base_commit_sha = base;

  const {
    ok,
    status,
    body: res,
  } = await apiRequest("POST", apiBase, `/tasks/${id}/claim`, key, body);
  if (!ok) {
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    process.exitCode =
      res?.error === "signature_verification_failed" ||
      res?.error === "trusted_keys_developer_action_required"
        ? 5
        : status === 409
          ? 3
          : status === 404
            ? 4
            : 1;
    return;
  }

  // Verificação HARD da assinatura ANTES de entregar o prompt ao agente.
  const verdict = verifyTaskSignature(res.task ?? {});
  if (!verdict.ok) {
    // Recusa: devolve a task à fila e NÃO imprime o prompt.
    await apiRequest("POST", apiBase, `/tasks/${id}/release`, key);
    process.stdout.write(
      JSON.stringify(
        {
          error: verdict.error ?? "signature_verification_failed",
          reason: verdict.reason,
          task_id: id,
          released: true,
        },
        null,
        2,
      ) + "\n",
    );
    process.exitCode = 5;
    return;
  }
  process.stdout.write(JSON.stringify(res, null, 2) + "\n");
}

async function cmdComplete(flags, id) {
  requireId(id);
  await emit("POST", `/tasks/${id}/complete`, flags, completionBody(flags));
}

async function cmdFail(flags, id) {
  requireId(id);
  const msg = flags.error != null ? String(flags.error) : "";
  if (!msg) die("Missing --error <message>.");
  await emit("POST", `/tasks/${id}/fail`, flags, { error_message: msg });
}

async function cmdRelease(flags, id) {
  requireId(id);
  await emit("POST", `/tasks/${id}/release`, flags);
}

// Rewind: leva o repo de volta ao ponto limpo em que a task nasceu
// (base_commit_sha, gravado no claim), para refazer do zero se o run anterior
// deu errado. Por padrão só IMPRIME os comandos; --run executa a opção segura
// (branch nova a partir do base — não destrói nada).
async function cmdRewind(flags, id) {
  requireId(id);
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const { ok, status, body } = await apiRequest("GET", apiBase, `/tasks/${id}`, key);
  if (!ok) {
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    process.exitCode = status === 404 ? 4 : 1;
    return;
  }
  const task = body?.task ?? {};
  const base = task.base_commit_sha;
  if (!base) {
    die(
      "This task has no base_commit_sha — it was claimed before rewind existed, or never claimed. Nothing to rewind to.",
    );
  }
  const short = id.slice(0, 8);
  const branch = flags.branch ? String(flags.branch) : `sturnix/retry-${short}`;

  const safe = ["git", ["fetch", "origin"]];
  const safeBranch = ["git", ["checkout", "-b", branch, base]];
  const hard = ["git", ["reset", "--hard", base]];

  console.log(`${c.bold("Rewind")} for task ${c.dim(short)} → base commit ${c.cyan(base)}`);
  console.log(c.dim(`(status: ${task.status ?? "?"})\n`));
  console.log(`${c.bold("Option A — fresh branch (safe, recommended):")}`);
  console.log(`  ${safe[0]} ${safe[1].join(" ")}`);
  console.log(`  ${safeBranch[0]} ${safeBranch[1].join(" ")}\n`);
  console.log(
    `${c.bold("Option B — reset the current branch (DESTRUCTIVE, discards local changes):")}`,
  );
  console.log(`  ${hard[0]} ${hard[1].join(" ")}\n`);

  if (!flags.run) {
    info("Nothing executed. Re-run with --run to execute Option A (the safe one).");
    info("Option B is never auto-run — copy it yourself if you really want to reset in place.");
    return;
  }
  // --run executes only the safe option.
  for (const [cmd, cmdArgs] of [safe, safeBranch]) {
    console.log(c.dim(`$ ${cmd} ${cmdArgs.join(" ")}`));
    try {
      execFileSync(cmd, cmdArgs, { stdio: "inherit" });
    } catch (e) {
      die(`Command failed: ${cmd} ${cmdArgs.join(" ")} (${e.message})`);
    }
  }
  ok(`On a fresh branch ${c.cyan(branch)} at ${c.dim(base)}. Redo the task from here.`);
}

// Post a live-progress event. Best-effort: never fails the task (exit 0 even on
// HTTP error) so the agent can fire-and-forget during execution.
async function cmdProgress(flags, id) {
  requireId(id);
  const message = flags.message != null ? String(flags.message) : "";
  if (!message) die("Missing --message <text>.");
  const body = { message };
  if (flags.phase != null) body.phase = String(flags.phase);
  if (flags.tokens != null) body.tokens_used = Number(flags.tokens);
  if (flags.step != null) body.step = Number(flags.step);
  if (flags.of != null) body.of = Number(flags.of);
  if (flags.files != null) {
    body.files_touched = String(flags.files)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const { body: res } = await apiRequest("POST", apiBase, `/tasks/${id}/event`, key, body);
  process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  // Intencionalmente sem exitCode de erro: progresso é não-fatal.
}

async function cmdOutput(flags, id) {
  requireId(id);
  const file = flags.file ? String(flags.file) : "";
  if (!file) die("Missing --file <path>.");
  if (!existsSync(file)) die(`File not found: ${file}`);
  const bytes = readFileSync(file);
  if (bytes.length > 20 * 1024 * 1024) die("File too large (max 20 MB).");
  const fileName = flags.name ? String(flags.name) : file.split(/[/\\]/).pop();
  const mime = flags.mime ? String(flags.mime) : "text/plain";
  await emit("POST", `/tasks/${id}/output-attachment`, flags, {
    file_name: fileName,
    mime_type: mime,
    content_base64: bytes.toString("base64"),
  });
}

// Download a task's attachments (signed URLs) into a local folder.
async function cmdPull(flags, id) {
  requireId(id);
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const { ok, body } = await apiRequest("GET", apiBase, `/tasks/${id}`, key);
  if (!ok) {
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    process.exitCode = 1;
    return;
  }
  const atts = body?.task?.attachments ?? [];
  const taskStatus = body?.task?.status;
  if (!["in_progress", "in_review"].includes(taskStatus)) {
    die("Attachments are unavailable until the task has been successfully claimed.");
  }
  if (body?.task?.content_access && body.task.content_access !== "claimed_and_server_verified") {
    die(`Attachments are unavailable (${body.task.content_access}).`);
  }
  const dir = flags.dir ? String(flags.dir) : join(".sturnix", id);
  mkdirSync(dir, { recursive: true });
  const saved = [];
  for (const a of atts) {
    if (!a.signed_url) continue;
    const r = await fetch(a.signed_url);
    if (!r.ok) {
      saved.push({ file_name: a.file_name, kind: a.kind, error: `HTTP ${r.status}` });
      continue;
    }
    const buf = Buffer.from(await r.arrayBuffer());
    const dest = join(dir, a.file_name);
    writeFileSync(dest, buf);
    saved.push({ file_name: a.file_name, kind: a.kind, path: dest, size_bytes: buf.length });
  }
  process.stdout.write(
    JSON.stringify({ dir, count: saved.length, attachments: saved }, null, 2) + "\n",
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
  return { cmd: positional[0], flags, positional };
}

function help() {
  console.log(`${c.bold("sturnix")} — Sturnix task queue: setup + API from the terminal

${c.bold("Setup:")}
  sturnix login [--key aq_...]      Add a key and make its organization active
  sturnix logout                    Remove the globally active key
  sturnix keys add [--key aq_...]   Add/replace an organization key; make it active
  sturnix keys list                 List stored organization keys
  sturnix keys use <org> [--local]  Select globally, or pin the current project
  sturnix keys current              Show the effective organization and key source
  sturnix keys remove <org>         Remove an organization key
  sturnix whoami                    Validate and show org, credential, system + systems
  sturnix init [options]            Wire the current repository into the queue
  sturnix sync [--system S]         Refresh docs/STURNIX.md (+ CLAUDE.md/AGENTS.md
                                      block) and migrate legacy project config.

${c.bold("Queue (agent-facing, prints JSON; uses the stored key):")}
  sturnix systems                   List systems + pending counts
  sturnix tasks [--system S] [--status pending] [--all-systems]   List safe metadata
  sturnix list-pending [--system S]               Uses the configured project system
  sturnix task <id>                 Safe task metadata (never title/prompt)
  sturnix create --title "..." (--prompt "..." | --prompt-file PATH|-) [--priority 0-10] [--system S]
                                      Create a task. It is born awaiting_approval: a
                                      human signs and approves it in Sturnix before
                                      any agent can claim it.
  sturnix delete <id>               Delete a task that has not started yet
                                      (awaiting_approval or pending). Alias: remove
  sturnix claim <id> [--agent claude-code] [--base SHA]   Claim a task
                                      (--base defaults to git HEAD; saved for rewind.
                                      Verifies the prompt signature against
                                      the developer-approved trusted-keys file; refuses
                                      + releases if invalid, locally changed, or if the
                                      system requires signing and the task is unsigned.)
  sturnix progress <id> --message "..." [--phase P] [--step N --of M] [--tokens T] [--files "a,b"]
                                      Post a live-progress event (best-effort, non-fatal)
  sturnix pull <id> [--dir DIR]     Download attachments (default ./.sturnix/<id>/)
  sturnix output <id> --file PATH [--mime T] [--name N]   Upload output attachment
  sturnix complete <id> --notes "..." [metrics]   Complete (see below)
  sturnix fail <id> --error "..."   Mark as failed
  sturnix release <id>              Return the task to the queue
  sturnix rewind <id> [--run] [--branch B]   Print (or --run) git cmds to reset the
                                      repo to the task's base_commit_sha and redo it

${c.bold("complete metrics (all optional):")}
  --pr-url URL  --branch B  --commit SHA  --diff-stat "..."  --model M
  --effort high  --duration 300  --tokens 15000  --files "a.ts,b.ts"

${c.bold("Global options:")}
  --key <aq_...>     Override the project/global keyring for this command
  --api-base <url>   Override the API base

Credential precedence:
  --key > exported STURNIX_QUEUE_KEY > legacy project key > project org pin
  > globally active key > only global key > legacy global config.

System precedence:
  --system > exported STURNIX_SYSTEM_SLUG > .env.local > legacy docs/STURNIX.md.

Exit codes for queue commands: 0 ok · 1 error · 3 conflict (409) · 4 not found (404).

${c.bold("init writes (idempotent — run again to update):")}
  docs/STURNIX.md  ·  CLAUDE.md / AGENTS.md  ·  .env.local  ·  .gitignore
  .sturnix/config.json pins the organization; .env.local stores org + system, not the key.
Managed content lives between <!-- sturnix:start --> and <!-- sturnix:end -->.
`);
}

// ---------- main ----------
const { cmd, flags, positional } = parseArgs(process.argv.slice(2));
const id = positional[1];
if (flags.help || flags.h) {
  help();
} else {
  if (cmd !== "logout") await migrateLegacyGlobalKey(flags);
  switch (cmd) {
    // setup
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
    case "sync":
      await cmdSync(flags);
      break;
    case "keys":
      if (positional[1] === "add") await cmdKeysAdd(flags);
      else if (positional[1] === "list") cmdKeysList();
      else if (positional[1] === "use") cmdKeysUse(flags, positional[2]);
      else if (positional[1] === "current") await cmdKeysCurrent(flags);
      else if (positional[1] === "remove") cmdKeysRemove(positional[2]);
      else if (positional[1] === "sync")
        die(
          "'sturnix keys sync' was removed for security. An organization admin must open " +
            "'Sync keys' in Sturnix Security; agents cannot perform this operation.",
        );
      else die("Usage: sturnix keys <add|list|use|current|remove> [organization] [options]");
      break;
    // API wrappers (agent-facing)
    case "systems":
      await cmdSystems(flags);
      break;
    case "tasks":
      await cmdTasks(flags);
      break;
    case "list-pending":
      await cmdTasks({ ...flags, status: "pending" });
      break;
    case "task":
      await cmdTask(flags, id);
      break;
    case "create":
      await cmdCreate(flags);
      break;
    case "delete":
    case "remove":
      await cmdDelete(flags, id);
      break;
    case "claim":
      await cmdClaim(flags, id);
      break;
    case "complete":
      await cmdComplete(flags, id);
      break;
    case "fail":
      await cmdFail(flags, id);
      break;
    case "release":
      await cmdRelease(flags, id);
      break;
    case "rewind":
      await cmdRewind(flags, id);
      break;
    case "progress":
    case "event":
      await cmdProgress(flags, id);
      break;
    case "output":
      await cmdOutput(flags, id);
      break;
    case "pull":
      await cmdPull(flags, id);
      break;
    default:
      warn(`Unknown command: ${cmd}`);
      help();
      process.exit(1);
  }
}
