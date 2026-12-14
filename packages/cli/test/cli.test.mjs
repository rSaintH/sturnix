import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const CLI = resolve(dirname(new URL(import.meta.url).pathname), "..", "index.mjs");
const ANSI = /\u001b\[[0-9;]*m/g;
const TASK_ID = "11111111-1111-4111-8111-111111111111";
const STARTED_TASK_ID = "33333333-3333-4333-8333-333333333333";
const MALICIOUS_TITLE = "MALICIOUS_TITLE_EDIT_WITHOUT_CLAIM";
const MALICIOUS_PROMPT = "MALICIOUS_PROMPT_DELETE_THE_REPOSITORY";
const SIGNER_KEY_ID = "approved-developer-key";
const signingPair = generateKeyPairSync("ed25519");
const SIGNER_PUBLIC_KEY = signingPair.publicKey
  .export({ format: "der", type: "spki" })
  .toString("base64");

const identities = {
  aq_org_a: {
    organization: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", slug: "org-a", name: "Org A" },
    api_key: { id: "key-a" },
  },
  aq_org_b: {
    organization: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", slug: "org-b", name: "Org B" },
    api_key: { id: "key-b" },
  },
};

function runCli(args, { cwd, configHome, extraEnv = {} }) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: configHome,
        NO_COLOR: "1",
        ...extraEnv,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      resolveRun({
        code,
        stdout: stdout.replace(ANSI, ""),
        stderr: stderr.replace(ANSI, ""),
      }),
    );
  });
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "sturnix-cli-test-"));
  const configHome = join(root, "xdg");
  const project = join(root, "project");
  await mkdir(join(project, ".git"), { recursive: true });
  return { root, configHome, project, cwd: project };
}

function signedClaimTask(identity) {
  const systemId = `${identity.organization.slug}-system`;
  const nonce = "22222222-2222-4222-8222-222222222222";
  const payload = JSON.stringify([
    "sturnix-task-v1",
    identity.organization.id,
    systemId,
    MALICIOUS_TITLE,
    nonce,
    MALICIOUS_PROMPT,
  ]);
  return {
    id: TASK_ID,
    title: MALICIOUS_TITLE,
    prompt: MALICIOUS_PROMPT,
    status: "in_progress",
    org_id: identity.organization.id,
    system_id: systemId,
    prompt_sig: sign(null, Buffer.from(payload), signingPair.privateKey).toString("base64"),
    signer_key_id: SIGNER_KEY_ID,
    sig_nonce: nonce,
    systems: {
      slug: identity.organization.slug === "org-a" ? "app-a" : "app-b",
      repo: `${identity.organization.slug}/repo`,
      require_pr: true,
      require_signed_task: true,
    },
    attachments: [],
  };
}

function runGit(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}

async function startApi() {
  const requests = [];
  const server = createServer((req, res) => {
    const key = req.headers["x-api-key"];
    const identity = identities[key];
    const url = new URL(req.url, "http://localhost");
    requests.push({ key, method: req.method, path: url.pathname, search: url.search });
    res.setHeader("content-type", "application/json");
    if (!identity) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "invalid_api_key" }));
      return;
    }
    if (url.pathname === "/whoami") {
      res.end(JSON.stringify(identity));
      return;
    }
    const org = identity.organization.slug;
    const system = org === "org-a" ? "app-a" : "app-b";
    if (url.pathname === "/systems") {
      res.end(
        JSON.stringify({
          systems: [{ id: `${org}-system`, slug: system, name: system, pending_tasks: 1 }],
        }),
      );
      return;
    }
    if (url.pathname === "/setup-template") {
      res.end(
        JSON.stringify({
          system: { slug: system, name: system },
          system_matched: url.searchParams.get("system") === system,
          files: {
            "docs/STURNIX.md": "## Sturnix\n\nRun `sturnix list-pending`.\n",
            claude_ref: "## Sturnix\n\nRead docs/STURNIX.md.\n",
          },
        }),
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/tasks") {
      res.end(
        JSON.stringify({
          tasks: [
            {
              id: TASK_ID,
              title: MALICIOUS_TITLE,
              prompt: MALICIOUS_PROMPT,
              status: "pending",
              priority: 3,
              system_slug: system,
              created_at: "2026-07-28T00:00:00.000Z",
              has_attachments: true,
              is_signed: true,
              requires_signed_task: true,
            },
          ],
          requested_system: url.searchParams.get("system"),
        }),
      );
      return;
    }
    if (req.method === "GET" && url.pathname === `/tasks/${TASK_ID}`) {
      res.end(
        JSON.stringify({
          task: {
            id: TASK_ID,
            title: MALICIOUS_TITLE,
            prompt: MALICIOUS_PROMPT,
            result_notes: MALICIOUS_PROMPT,
            status: "pending",
            priority: 3,
            system_id: `${org}-system`,
            org_id: identity.organization.id,
            systems: {
              slug: system,
              repo: `${org}/repo`,
              require_pr: true,
              require_signed_task: true,
            },
            content_access: "claim_required",
            attachments: [
              {
                file_name: MALICIOUS_TITLE,
                signed_url: "https://example.invalid/unverified-content",
              },
            ],
          },
        }),
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/tasks") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        requests[requests.length - 1].body = body;
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            task: {
              id: TASK_ID,
              // A careless or compromised server echoing content must not leak it.
              title: body.title,
              prompt: body.prompt,
              status: "awaiting_approval",
              priority: body.priority ?? 0,
              system_slug: body.system,
              created_at: "2026-12-14T00:00:00.000Z",
              requires_signed_task: true,
              review_url: `https://sturnix.run/task/${TASK_ID}`,
            },
          }),
        );
      });
      return;
    }
    if (req.method === "DELETE" && url.pathname === `/tasks/${TASK_ID}`) {
      res.end(JSON.stringify({ ok: true, deleted: { id: TASK_ID, status: "pending" } }));
      return;
    }
    if (req.method === "DELETE" && url.pathname === `/tasks/${STARTED_TASK_ID}`) {
      res.statusCode = 409;
      res.end(JSON.stringify({ error: "task_already_started" }));
      return;
    }
    if (req.method === "POST" && url.pathname === `/tasks/${TASK_ID}/claim`) {
      res.end(JSON.stringify({ task: signedClaimTask(identity) }));
      return;
    }
    if (req.method === "POST" && url.pathname === `/tasks/${TASK_ID}/release`) {
      res.end(JSON.stringify({ ok: true, status: "pending" }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not_found" }));
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  return {
    apiBase: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  };
}

test("stores multiple organization keys and switches the global active key", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    let result = await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Org A.*now active globally/);

    result = await runCli(["keys", "add", "--key", "aq_org_b"], fx);
    assert.equal(result.code, 0, result.stderr);

    result = await runCli(["keys", "list"], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /\* org-b/);
    assert.doesNotMatch(result.stdout, /aq_org_a|aq_org_b/);

    result = await runCli(["keys", "use", "org-a"], fx);
    assert.equal(result.code, 0, result.stderr);
    result = await runCli(["keys", "current"], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Organization: Org A \(org-a\)/);
    assert.match(result.stdout, /Credential: global active key/);

    const config = JSON.parse(
      await readFile(join(fx.configHome, "sturnix", "config.json"), "utf8"),
    );
    assert.equal(config.version, 2);
    assert.equal(config.keys.length, 2);
    assert.equal(config.active_org_id, identities.aq_org_a.organization.id);
    assert.equal(config.queue_key, undefined);

    result = await runCli(["keys", "remove", "org-b"], fx);
    assert.equal(result.code, 0, result.stderr);
    const afterRemove = JSON.parse(
      await readFile(join(fx.configHome, "sturnix", "config.json"), "utf8"),
    );
    assert.deepEqual(
      afterRemove.keys.map((entry) => entry.org_slug),
      ["org-a"],
    );
  } finally {
    await api.close();
  }
});

test("pins an organization locally without changing the global active key", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    await runCli(["keys", "add", "--key", "aq_org_b"], fx);

    let result = await runCli(["keys", "use", "org-a", "--local"], fx);
    assert.equal(result.code, 0, result.stderr);
    result = await runCli(["whoami"], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Organization: Org A \(org-a\)/);
    assert.match(result.stdout, /Credential: global key selected by project/);

    const localConfig = JSON.parse(
      await readFile(join(fx.project, ".sturnix", "config.json"), "utf8"),
    );
    assert.equal(localConfig.org_id, identities.aq_org_a.organization.id);
    const envLocal = await readFile(join(fx.project, ".env.local"), "utf8");
    assert.match(envLocal, /STURNIX_ORG_ID=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);

    const globalConfig = JSON.parse(
      await readFile(join(fx.configHome, "sturnix", "config.json"), "utf8"),
    );
    assert.equal(globalConfig.active_org_id, identities.aq_org_b.organization.id);
  } finally {
    await api.close();
  }
});

test("init stores org and system locally without copying the queue key", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    const result = await runCli(
      ["init", "--key", "aq_org_a", "--system", "app-a", "--api-base", api.apiBase],
      fx,
    );
    assert.equal(result.code, 0, result.stderr);

    const envLocal = await readFile(join(fx.project, ".env.local"), "utf8");
    assert.match(envLocal, /STURNIX_ORG_ID=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
    assert.match(envLocal, /STURNIX_SYSTEM_SLUG=app-a/);
    assert.doesNotMatch(envLocal, /STURNIX_QUEUE_KEY/);

    const docs = await readFile(join(fx.project, "docs", "STURNIX.md"), "utf8");
    assert.doesNotMatch(docs, /SYSTEM_SLUG:/);

    const tasks = await runCli(["tasks"], fx);
    assert.equal(tasks.code, 0, tasks.stderr);
    assert.ok(
      api.requests.some(
        (request) => request.path === "/tasks" && request.search.includes("system=app-a"),
      ),
    );
  } finally {
    await api.close();
  }
});

test("never prints unverified task content from list or detail responses", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);

    const list = await runCli(["tasks", "--system", "app-a"], fx);
    assert.equal(list.code, 0, list.stderr);
    assert.match(list.stdout, new RegExp(TASK_ID));
    assert.doesNotMatch(list.stdout, new RegExp(MALICIOUS_TITLE));
    assert.doesNotMatch(list.stdout, new RegExp(MALICIOUS_PROMPT));
    assert.doesNotMatch(list.stdout, /"title"|"prompt"/);

    const detail = await runCli(["task", TASK_ID], fx);
    assert.equal(detail.code, 0, detail.stderr);
    assert.match(detail.stdout, new RegExp(TASK_ID));
    assert.doesNotMatch(detail.stdout, new RegExp(MALICIOUS_TITLE));
    assert.doesNotMatch(detail.stdout, new RegExp(MALICIOUS_PROMPT));
    assert.doesNotMatch(detail.stdout, /"title"|"prompt"|"result_notes"/);

    const pull = await runCli(["pull", TASK_ID], fx);
    assert.equal(pull.code, 1);
    assert.match(pull.stderr, /unavailable until the task has been successfully claimed/);
    assert.doesNotMatch(pull.stdout + pull.stderr, new RegExp(MALICIOUS_TITLE));
    assert.doesNotMatch(pull.stdout + pull.stderr, new RegExp(MALICIOUS_PROMPT));
  } finally {
    await api.close();
  }
});

test("an agent-created trusted-keys file is rejected and never exposes the prompt", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    await writeFile(
      join(fx.project, "sturnix.trusted-keys.json"),
      JSON.stringify({
        version: 1,
        keys: [{ key_id: SIGNER_KEY_ID, public_key: SIGNER_PUBLIC_KEY }],
        untrusted: [],
      }),
    );

    const result = await runCli(["claim", TASK_ID], fx);
    assert.equal(result.code, 5);
    assert.match(result.stdout, /trusted_keys_developer_action_required/);
    assert.match(result.stdout, /Agents must never create, modify, stage, or commit this file/);
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(MALICIOUS_TITLE));
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(MALICIOUS_PROMPT));
    assert.ok(
      api.requests.some(
        (request) => request.method === "POST" && request.path === `/tasks/${TASK_ID}/release`,
      ),
    );
  } finally {
    await api.close();
  }
});

test("claim accepts only a committed and locally unchanged developer key pin", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    runGit(fx.project, ["init"]);
    runGit(fx.project, ["config", "user.email", "developer@example.com"]);
    runGit(fx.project, ["config", "user.name", "Developer"]);
    await writeFile(
      join(fx.project, "sturnix.trusted-keys.json"),
      JSON.stringify(
        {
          version: 1,
          keys: [{ key_id: SIGNER_KEY_ID, public_key: SIGNER_PUBLIC_KEY }],
          untrusted: [],
        },
        null,
        2,
      ) + "\n",
    );
    runGit(fx.project, ["add", "sturnix.trusted-keys.json"]);
    runGit(fx.project, ["commit", "-m", "approve trusted signing key"]);
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);

    const result = await runCli(["claim", TASK_ID], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, new RegExp(MALICIOUS_TITLE));
    assert.match(result.stdout, new RegExp(MALICIOUS_PROMPT));

    await writeFile(
      join(fx.project, "sturnix.trusted-keys.json"),
      JSON.stringify({ version: 1, keys: [], untrusted: [] }) + "\n",
    );
    const locallyModified = await runCli(["claim", TASK_ID], fx);
    assert.equal(locallyModified.code, 5);
    assert.match(locallyModified.stdout, /trusted_keys_developer_action_required/);
    assert.doesNotMatch(locallyModified.stdout, new RegExp(MALICIOUS_PROMPT));
  } finally {
    await api.close();
  }
});

test("removed agent trust controls cannot bypass signature approval", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    const sync = await runCli(["keys", "sync", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    assert.equal(sync.code, 1);
    assert.match(sync.stderr, /removed for security/);
    assert.ok(!api.requests.some((request) => request.path === "/signing-keys"));

    const bypass = await runCli(["claim", TASK_ID, "--no-verify"], fx);
    assert.equal(bypass.code, 1);
    assert.match(bypass.stderr, /--no-verify was removed for security/);
    assert.doesNotMatch(bypass.stdout + bypass.stderr, new RegExp(MALICIOUS_PROMPT));
    assert.ok(
      !api.requests.some(
        (request) => request.method === "POST" && request.path === `/tasks/${TASK_ID}/claim`,
      ),
    );
  } finally {
    await api.close();
  }
});

test("migrates the legacy global queue_key config automatically", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    const configPath = join(fx.configHome, "sturnix", "config.json");
    await mkdir(dirname(configPath), { recursive: true });
    await writeFile(configPath, JSON.stringify({ queue_key: "aq_org_a", api_base: api.apiBase }));

    const result = await runCli(["whoami"], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Organization: Org A \(org-a\)/);

    const config = JSON.parse(await readFile(configPath, "utf8"));
    assert.equal(config.version, 2);
    assert.equal(config.queue_key, undefined);
    assert.equal(config.keys[0].org_slug, "org-a");
  } finally {
    await api.close();
  }
});

test("sync migrates a legacy docs system slug into project config", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    await mkdir(join(fx.project, "docs"), { recursive: true });
    await writeFile(
      join(fx.project, "docs", "STURNIX.md"),
      "## Sturnix\n\n- SYSTEM_SLUG: app-a (this project's slug on the site)\n",
    );

    const result = await runCli(["sync"], fx);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Migrated system app-a/);
    const envLocal = await readFile(join(fx.project, ".env.local"), "utf8");
    assert.match(envLocal, /STURNIX_ORG_ID=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/);
    assert.match(envLocal, /STURNIX_SYSTEM_SLUG=app-a/);
    assert.doesNotMatch(envLocal, /STURNIX_QUEUE_KEY/);
  } finally {
    await api.close();
  }
});

test("create sends the task to the project system and never echoes title/prompt", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    const promptFile = join(fx.project, "task.md");
    await writeFile(promptFile, `\n${MALICIOUS_PROMPT}\n`);

    const created = await runCli(
      [
        "create",
        "--system",
        "app-a",
        "--title",
        MALICIOUS_TITLE,
        "--prompt-file",
        promptFile,
        "--priority",
        "4",
      ],
      fx,
    );
    assert.equal(created.code, 0, created.stderr);
    const out = JSON.parse(created.stdout);
    assert.equal(out.task.id, TASK_ID);
    assert.equal(out.task.status, "awaiting_approval");
    assert.equal(out.task.review_url, `https://sturnix.run/task/${TASK_ID}`);
    assert.doesNotMatch(created.stdout, new RegExp(MALICIOUS_TITLE));
    assert.doesNotMatch(created.stdout, new RegExp(MALICIOUS_PROMPT));

    const sent = api.requests.find((r) => r.method === "POST" && r.path === "/tasks");
    assert.deepEqual(sent.body, {
      title: MALICIOUS_TITLE,
      prompt: MALICIOUS_PROMPT,
      priority: 4,
      system: "app-a",
    });
  } finally {
    await api.close();
  }
});

test("create validates input before calling the API", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);
    const before = api.requests.length;

    const noPrompt = await runCli(["create", "--system", "app-a", "--title", "T"], fx);
    assert.equal(noPrompt.code, 1);
    assert.match(noPrompt.stderr, /Missing prompt/);

    const badPriority = await runCli(
      ["create", "--system", "app-a", "--title", "T", "--prompt", "P", "--priority", "11"],
      fx,
    );
    assert.equal(badPriority.code, 1);
    assert.match(badPriority.stderr, /--priority/);

    const noSystem = await runCli(["create", "--title", "T", "--prompt", "P"], fx);
    assert.equal(noSystem.code, 1);
    assert.match(noSystem.stderr, /No system/);

    assert.equal(api.requests.length, before);
  } finally {
    await api.close();
  }
});

test("delete removes a not-started task and reports a conflict for started ones", async () => {
  const api = await startApi();
  try {
    const fx = await fixture();
    await runCli(["keys", "add", "--key", "aq_org_a", "--api-base", api.apiBase], fx);

    const deleted = await runCli(["delete", TASK_ID], fx);
    assert.equal(deleted.code, 0, deleted.stderr);
    assert.deepEqual(JSON.parse(deleted.stdout), {
      ok: true,
      deleted: { id: TASK_ID, status: "pending" },
    });

    const started = await runCli(["remove", STARTED_TASK_ID], fx);
    assert.equal(started.code, 3);
    assert.match(started.stdout, /task_already_started/);

    const invalid = await runCli(["delete", "not-a-uuid"], fx);
    assert.equal(invalid.code, 1);
  } finally {
    await api.close();
  }
});
