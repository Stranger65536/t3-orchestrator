const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { makePatch } = require("../tools/build-package.cjs");
const { sha256 } = require("../tools/t3ex/asar.cjs");
const { delegationHost, mobileHost } = require("../tools/mobile-host.cjs");
const pin = require("../tools/t3ex/inputs.json");

test("delegationActive and localDelegationActive reflect named vs Default policies", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "t3o-delegation-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "environment-id"), "env-local");
  const hostDir = path.join(dir, "host");
  const hostFile = path.join(dir, "host.mjs");
  const patched = delegationHost(mobileHost(pin.managedHost) + "\n/* T3 Orchestrator quota continuation */\n");
  fs.writeFileSync(hostFile, patched + "\nexport {t3xCreateServerHost};");
  const { t3xCreateServerHost } = await import(pathToFileURL(hostFile));

  const api = {};
  const id = "t3-orchestrator";
  const code = Buffer.from("export function activate() {}");
  const hash = sha256(code);
  const rel = `code/${id}/${hash}.mjs`;
  fs.mkdirSync(path.join(hostDir, "code", id), { recursive: true });
  fs.writeFileSync(path.join(hostDir, rel), code);
  fs.writeFileSync(path.join(hostDir, "index.json"), JSON.stringify({
    extensions: [{ id, version: "1", sha256: hash, file: rel }],
  }));

  const host = t3xCreateServerHost({
    dir: hostDir,
    importModule: async () => ({ activate: (m) => Object.assign(api, m) }),
  });
  await host.reload();

  assert.equal(await host.delegationActive("env-local", "thread-1"), null);
  assert.equal(await host.localDelegationActive("thread-1"), null);
  assert.equal(await host.delegationActive("env-remote", "thread-1"), null);

  await api.delegation.update({
    environmentId: "env-local",
    threadId: "thread-1",
    policy: {
      label: "GLM",
      roles: { "Code Reviewer": [{ providerInstanceId: "pi", model: "openrouter/z-ai/glm-5.3-flash", options: { thinking: "max" } }] },
    },
  });

  assert.deepEqual(await host.delegationActive("env-local", "thread-1"), { managed: true, label: "GLM" });
  assert.deepEqual(await host.localDelegationActive("thread-1"), { managed: true, label: "GLM" });
  assert.deepEqual(await host.localDelegationActive("child-1", "thread-1"), { managed: true, label: "GLM" });
  assert.equal(await host.delegationActive("env-remote", "thread-1"), null);
  assert.deepEqual(await host.delegationRoute("env-local", "thread-1", "[Code Reviewer] Review change"), {
    targets: [{ providerInstanceId: "pi", model: "openrouter/z-ai/glm-5.3-flash", options: { thinking: "max" } }],
  });
  assert.match((await host.delegationRoute("env-local", "thread-1", "Review change")).error, /configured \[Role\]/);

  await api.delegation.update({
    environmentId: "env-local",
    threadId: "thread-1",
    policy: null,
    selection: { role: "orchestrator", preset: "default", revision: "rev-1" },
  });

  assert.equal(await host.delegationActive("env-local", "thread-1"), null);
  assert.equal(await host.localDelegationActive("thread-1"), null);
  assert.equal(await host.delegationRoute("env-local", "thread-1", "[Code Reviewer] Review change"), null);
});

test("patch manifest pins Pi, OpenCode v1/v2, and Antigravity/ACP delegation hooks", () => {
  const patch = makePatch();
  assert.deepEqual(
    patch.extras.map((e) => e.key),
    [
      "apps/server/dist/mcpInjection-tIoH7Ume.mjs",
      "apps/server/dist/adapter-CbTLqDU_.mjs",
      "apps/server/dist/adapter-DQe2_z6Z.mjs",
      "apps/server/dist/adapter-BHqntHTL.mjs",
    ]
  );
  assert.equal(
    patch.upgrades[0].before,
    "b9a8040791b0fd377cf6925a1d9049b7d7f8457256a1ec47cddf7a431c4854fc"
  );
  assert.equal(patch.upgrades[0].keepRuntime, true);
  assert.deepEqual(patch.upgrades[0].extrasBefore,
    Object.fromEntries(patch.extras.map(extra => [extra.key, extra.after])));
});
