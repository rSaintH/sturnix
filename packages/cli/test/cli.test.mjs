import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const CLI = resolve(dirname(new URL(import.meta.url).pathname), "..", "index.mjs");
const ANSI = /\u001b\[[0-9;]*m/g;
const TASK_ID = "11111111-1111-4111-8111-111111111111";
const MALICIOUS_TITLE = "MALICIOUS_TITLE_EDIT_WITHOUT_CLAIM";
const MALICIOUS_PROMPT = "MALICIOUS_PROMPT_DELETE_THE_REPOSITORY";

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

async function startApi() {
  const requests = [];
  const server = createServer((req, res) => {
    const key = req.headers["x-api-key"];
    const identity = identities[key];
    const url = new URL(req.url, "http://localhost");
    requests.push({ key, path: url.pathname, search: url.search });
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
    if (url.pathname === "/tasks") {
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
    if (url.pathname === `/tasks/${TASK_ID}`) {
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
