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
import { execFileSync } from "node:child_process";
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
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
      die(`Invalid or revoked key (${err}). Run 'workaegis login' with a valid aq_... key.`);
    }
    die(`API error (${status}): ${err}`);
  }
  return body;
}

// Resolve the key or die with a helpful message (used by API subcommands).
function requireKey(flags) {
  const key = resolveKey(flags);
  if (!key) die("No key. Run 'workaegis login' first (or pass --key / set WORKAEGIS_QUEUE_KEY).");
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
    console.log(
      c.dim(`Paste your queue key (aq_...). Generate one on the site's "API Keys" page.`),
    );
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
    warn(
      "Register the system on the site and run 'workaegis init' again, or edit the slug by hand.",
    );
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
    c.dim(
      `Ask the agent: "check the site and do the pending tasks". It will follow docs/WORKAEGIS.md.`,
    ),
  );
}

// Refresh ONLY the docs (docs/WORKAEGIS.md + the CLAUDE.md/AGENTS.md managed block)
// from the server template. Non-interactive, does not touch .env/.gitignore. Meant to
// run at the start of every queue session so the agent always follows the latest flow.
async function cmdSync(flags) {
  const apiBase = resolveApiBase(flags);
  const key = requireKey(flags);
  const cwd = process.cwd();
  const docPath = join(cwd, "docs", "WORKAEGIS.md");

  // Slug precedence: --system > the one already written in docs/WORKAEGIS.md > none.
  // Keeping the current slug is important: without it the template falls back to the
  // placeholder and would wipe the real slug.
  let slug = flags.system ? String(flags.system) : null;
  if (!slug && existsSync(docPath)) {
    const m = readFileSync(docPath, "utf8").match(/SYSTEM_SLUG:\s*(\S+)/);
    if (m && m[1] !== "<this-system-slug>") slug = m[1];
  }

  const q = slug ? `?system=${encodeURIComponent(slug)}` : "";
  const tpl = await apiGet(apiBase, `/setup-template${q}`, key);
  const files = tpl.files ?? {};
  const workaegisContent = files["docs/WORKAEGIS.md"];
  const claudeRefBlock = files["claude_ref"];
  if (!workaegisContent || !claudeRefBlock) die("Endpoint response missing the expected files.");

  const label = {
    created: "created",
    updated: "updated",
    "updated-noop": "already up to date",
    appended: "block appended",
    upgraded: "migrated to markers + updated",
  };

  mkdirSync(dirname(docPath), { recursive: true });
  const rDoc = upsertManagedBlock(docPath, workaegisContent);
  (rDoc === "updated-noop" ? info : ok)(`docs/WORKAEGIS.md: ${label[rDoc]}.`);

  // Only refresh CLAUDE.md/AGENTS.md if they already exist — sync never creates them
  // (that's init's job). Keeps sync purely a docs refresh.
  for (const name of ["CLAUDE.md", "AGENTS.md"]) {
    const p = join(cwd, name);
    if (!existsSync(p)) continue;
    const r = upsertManagedBlock(p, claudeRefBlock, { header: `# ${name.replace(".md", "")}` });
    (r === "updated-noop" ? info : ok)(`${name}: ${label[r]}.`);
  }

  if (!slug) {
    warn(
      "No system slug found — synced with the placeholder. Run 'workaegis init --system <slug>' once.",
    );
  }
}

// ---------- API subcommands (agent-facing) ----------
async function cmdSystems(flags) {
  await emit("GET", "/systems", flags);
}

async function cmdTasks(flags) {
  const status = flags.status ? String(flags.status) : "pending";
  const qs = new URLSearchParams({ status });
  if (flags.system) qs.set("system", String(flags.system));
  await emit("GET", `/tasks?${qs.toString()}`, flags);
}

async function cmdTask(flags, id) {
  requireId(id);
  await emit("GET", `/tasks/${id}`, flags);
}

// ---------- assinatura de prompt ----------
// Arquivo com as públicas autorizadas, FIXADO no repo (commitado, revisado em PR).
const TRUSTED_KEYS_FILE = "workaegis.trusted-keys.json";

// Procura o arquivo de chaves confiáveis subindo de cwd até a raiz do FS.
function findTrustedKeysPath() {
  let dir = process.cwd();
  for (;;) {
    const p = join(dir, TRUSTED_KEYS_FILE);
    if (existsSync(p)) return p;
    const parent = resolve(dir, "..");
    if (parent === dir) return null;
    dir = parent;
  }
}

function readTrustedKeys() {
  const p = findTrustedKeysPath();
  if (!p) return null;
  try {
    const doc = JSON.parse(readFileSync(p, "utf8"));
    const map = new Map();
    for (const k of doc.keys ?? []) map.set(k.key_id, k);
    // Lista de não-confiáveis (chaves comprometidas). Distrust vence: se a key
    // estiver aqui, o claim é recusado mesmo que também esteja em keys.
    const untrusted = new Set(doc.untrusted ?? []);
    return { map, untrusted };
  } catch {
    return null;
  }
}

// Payload canônico assinado — DEVE bater byte a byte com o do navegador.
function canonicalPayload(task) {
  return JSON.stringify([
    "workaegis-task-v1",
    task.org_id,
    task.system_id,
    task.title,
    task.sig_nonce,
    task.prompt,
  ]);
}

// Verifica a assinatura da task contra as públicas fixadas no repo.
// Retorna { ok: boolean, reason?: string }.
function verifyTaskSignature(task, flags) {
  if (flags["no-verify"]) return { ok: true, reason: "verification skipped (--no-verify)" };
  const requireSigned = task?.systems?.require_signed_task === true;

  if (!task?.prompt_sig) {
    if (requireSigned) {
      return { ok: false, reason: "system requires a signed task, but this task is unsigned" };
    }
    return { ok: true, reason: "unsigned task allowed (system does not require signing)" };
  }

  const trusted = readTrustedKeys();
  if (!trusted) {
    return {
      ok: false,
      reason: `no ${TRUSTED_KEYS_FILE} found in the repo — run 'workaegis keys sync' and commit it`,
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
    process.exitCode = status === 409 ? 3 : status === 404 ? 4 : 1;
    return;
  }

  // Verificação HARD da assinatura ANTES de entregar o prompt ao agente.
  const verdict = verifyTaskSignature(res.task ?? {}, flags);
  if (!verdict.ok) {
    // Recusa: devolve a task à fila e NÃO imprime o prompt.
    await apiRequest("POST", apiBase, `/tasks/${id}/release`, key);
    process.stdout.write(
      JSON.stringify(
        {
          error: "signature_verification_failed",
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

// workaegis keys sync — baixa as públicas autorizadas da org e FIXA no repo.
async function cmdKeysSync(flags) {
  const key = requireKey(flags);
  const apiBase = resolveApiBase(flags);
  const { ok, status, body } = await apiRequest("GET", apiBase, "/signing-keys", key);
  if (!ok) {
    process.stdout.write(JSON.stringify(body, null, 2) + "\n");
    process.exitCode = status === 401 ? 1 : status;
    return;
  }
  const doc = { version: 1, keys: body.keys ?? [], untrusted: body.untrusted ?? [] };
  const dest = join(process.cwd(), TRUSTED_KEYS_FILE);
  writeFileSync(dest, JSON.stringify(doc, null, 2) + "\n");
  const nUntrusted = doc.untrusted.length;
  console.log(
    `${c.green("✓")} ${TRUSTED_KEYS_FILE}: ${doc.keys.length} key(s)` +
      (nUntrusted ? `, ${nUntrusted} compromised (untrusted)` : "") +
      " written.",
  );
  info("Commit this file so the agent can verify signatures offline (review it in the PR).");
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
  const branch = flags.branch ? String(flags.branch) : `workaegis/retry-${short}`;

  const safe = ["git", ["fetch", "origin"]];
  const safeBranch = ["git", ["checkout", "-b", branch, base]];
  const hard = ["git", ["reset", "--hard", base]];

  console.log(`${c.bold("Rewind")} for task ${c.dim(short)} → base commit ${c.cyan(base)}`);
  console.log(c.dim(`(task: ${task.title ?? "?"} · status: ${task.status ?? "?"})\n`));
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
  const dir = flags.dir ? String(flags.dir) : join(".workaegis", id);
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
  console.log(`${c.bold("workaegis")} — Workaegis task queue: setup + API from the terminal

${c.bold("Setup:")}
  workaegis login [--key aq_...]      Store your key globally (validated)
  workaegis logout                    Remove the stored key
  workaegis whoami                    Validate the key and list the org's systems
  workaegis init [options]            Wire the current repository into the queue
  workaegis sync [--system S]         Refresh docs/WORKAEGIS.md (+ CLAUDE.md/AGENTS.md
                                      block) from the server. Docs-only, non-interactive.

${c.bold("Queue (agent-facing, prints JSON; uses the stored key):")}
  workaegis systems                   List systems + pending counts
  workaegis tasks [--system S] [--status pending]   List tasks
  workaegis list-pending [--system S]               Shortcut for --status pending
  workaegis task <id>                 Task details (attachments with signed URLs)
  workaegis claim <id> [--agent claude-code] [--base SHA] [--no-verify]   Claim a task
                                      (--base defaults to git HEAD; saved for rewind.
                                      Verifies the prompt signature against
                                      workaegis.trusted-keys.json; refuses + releases if
                                      invalid, or if the system requires signing and the
                                      task is unsigned. --no-verify bypasses.)
  workaegis keys sync                 Pull the org's authorized signing keys into
                                      workaegis.trusted-keys.json (commit it — review in PR)
  workaegis progress <id> --message "..." [--phase P] [--step N --of M] [--tokens T] [--files "a,b"]
                                      Post a live-progress event (best-effort, non-fatal)
  workaegis pull <id> [--dir DIR]     Download attachments (default ./.workaegis/<id>/)
  workaegis output <id> --file PATH [--mime T] [--name N]   Upload output attachment
  workaegis complete <id> --notes "..." [metrics]   Complete (see below)
  workaegis fail <id> --error "..."   Mark as failed
  workaegis release <id>              Return the task to the queue
  workaegis rewind <id> [--run] [--branch B]   Print (or --run) git cmds to reset the
                                      repo to the task's base_commit_sha and redo it

${c.bold("complete metrics (all optional):")}
  --pr-url URL  --branch B  --commit SHA  --diff-stat "..."  --model M
  --effort high  --duration 300  --tokens 15000  --files "a.ts,b.ts"

${c.bold("Global options:")}
  --key <aq_...>     Use this key (otherwise: env WORKAEGIS_QUEUE_KEY > global config)
  --api-base <url>   Override the API base

Exit codes for queue commands: 0 ok · 1 error · 3 conflict (409) · 4 not found (404).

${c.bold("init writes (idempotent — run again to update):")}
  docs/WORKAEGIS.md  ·  CLAUDE.md / AGENTS.md  ·  .env.local  ·  .gitignore
Managed content lives between <!-- workaegis:start --> and <!-- workaegis:end -->.
`);
}

// ---------- main ----------
const { cmd, flags, positional } = parseArgs(process.argv.slice(2));
const id = positional[1];
if (flags.help || flags.h) {
  help();
} else {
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
      if (positional[1] === "sync") await cmdKeysSync(flags);
      else die("Usage: workaegis keys sync");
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
