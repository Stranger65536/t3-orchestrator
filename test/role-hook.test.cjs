const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { test } = require("node:test");

const script = path.join(__dirname, "..", "tools", "role-hook.cjs");
const THREAD = "thread-1";

function world(record) {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "t3o role é "));
  const server = path.join(user, "t3x-server");
  fs.mkdirSync(path.join(server, "delegation-policy"), { recursive: true });
  fs.writeFileSync(path.join(user, "environment-id"), "env-1\n");
  const key = crypto.createHash("sha256").update(JSON.stringify(["env-1", THREAD])).digest("hex");
  const file = path.join(server, "delegation-policy", key + ".json");
  const save = (next) => fs.writeFileSync(file, JSON.stringify(next));
  if (record) save(record);
  const run = (input, env = { T3CODE_THREAD_ID: THREAD }) => {
    const result = spawnSync(process.execPath, [script, server], {
      input: typeof input === "string" ? input : JSON.stringify({ session_id: "s1", ...input }),
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null;
  };
  return { run, save, user, server };
}

const orchestrator = {
  label: "Claude", isDefault: false,
  roles: { Orchestrator: [], Build: [{ model: "a" }], Explorer: [{ model: "b" }], Profiler: [] },
  selection: { role: "orchestrator", preset: "claude-only" },
};
const builder = { ...orchestrator, selection: { role: "builder", preset: "claude-only" } };
const start = { hook_event_name: "SessionStart", source: "startup" };
const prompt = { hook_event_name: "UserPromptSubmit", prompt: "hi" };
const tool = (name, input = {}) => ({ hook_event_name: "PreToolUse", tool_name: name, tool_input: input });

test("session start adds the rules and the preset's configured roles", () => {
  const out = world(orchestrator).run(start);
  assert.equal(out.hookEventName, "SessionStart");
  assert.match(out.additionalContext, /role is Orchestrator/);
  assert.match(out.additionalContext, /delegate_task/);
  assert.match(out.additionalContext, /\[Build\], \[Explorer\]\./);
});

test("compaction re-adds the rules", () => {
  const { run } = world(orchestrator);
  run(start);
  assert.match(run({ ...start, source: "compact" }).additionalContext, /role is Orchestrator/);
});

test("prompts speak only when the role changes", () => {
  const { run, save } = world(orchestrator);
  run(start);
  assert.equal(run(prompt), null);
  save(builder);
  assert.match(run(prompt).additionalContext, /no longer/);
  assert.equal(run(prompt), null);
  save(orchestrator);
  assert.match(run(prompt).additionalContext, /role is Orchestrator/);
});

test("a role chosen after session start arrives with the first prompt", () => {
  const { run, save } = world();
  assert.equal(run(start), null);
  save(orchestrator);
  assert.match(run(prompt).additionalContext, /role is Orchestrator/);
});

test("other roles and unknown threads stay silent", () => {
  assert.equal(world(builder).run(start), null);
  assert.equal(world(builder).run(prompt), null);
  assert.equal(world(orchestrator).run(start, {}), null);
  assert.equal(world(orchestrator).run(start, { T3CODE_THREAD_ID: "child" }), null);
  assert.equal(world(orchestrator).run("not json"), null);
});

test("native subagent tools are denied for an orchestrator with a named preset", () => {
  const { run } = world(orchestrator);
  for (const name of ["Agent", "Task", "spawn_agent"]) {
    const out = run(tool(name));
    assert.equal(out.permissionDecision, "deny", name);
    assert.match(out.permissionDecisionReason, /delegate_task/);
  }
  assert.equal(run(tool("Bash")), null);
  assert.equal(run(tool("Agent", { subagent_type: "web-fetch" })), null);
});

test("Default routing and other roles keep native subagents", () => {
  assert.equal(world({ ...orchestrator, isDefault: true, roles: {} }).run(tool("Agent")), null);
  assert.equal(world(builder).run(tool("Agent")), null);
});

async function host() {
  return import(pathToFileURL(path.join(__dirname, "..", "tools", "role-hook-host.mjs")));
}

async function installer(extra = {}) {
  const { roleHooks } = await host();
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "t3o install é "));
  const dataDir = path.join(user, "t3x-server", "data", "t3-orchestrator");
  const env = { CLAUDE_CONFIG_DIR: path.join(user, "claude"), CODEX_HOME: path.join(user, "codex") };
  const api = roleHooks({ dataDir, log() {} }, fs.readFileSync(script, "utf8"),
    { env, nodeAvailable: () => true, ...extra });
  const providers = [
    { instanceId: "claudeAgent", driver: "claudeAgent" },
    { instanceId: "codex", driver: "codex" },
    { instanceId: "pi", driver: "pi" },
  ];
  const states = async () => Object.fromEntries((await api.status({ providers })).map((p) => [p.instanceId, p.state]));
  const claude = path.join(env.CLAUDE_CONFIG_DIR, "settings.json");
  const codex = path.join(env.CODEX_HOME, "hooks.json");
  const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  return { api, user, dataDir, providers, states, claude, codex, json };
}

test("install adds the hooks and keeps everything else", async () => {
  const { api, states, claude, json, providers } = await installer();
  fs.mkdirSync(path.dirname(claude), { recursive: true });
  const mine = { model: "x", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "mine" }] }] } };
  fs.writeFileSync(claude, JSON.stringify(mine));
  assert.deepEqual(await states(), { claudeAgent: "missing", codex: "missing", pi: "unsupported" });
  await api.apply({ providers, instanceId: "claudeAgent", action: "install" });
  assert.equal((await states()).claudeAgent, "installed");
  const written = json(claude);
  assert.equal(written.model, "x");
  assert.equal(written.hooks.PreToolUse[0].hooks[0].command, "mine");
  assert.equal(written.hooks.PreToolUse.length, 2);
  assert.ok(written.hooks.SessionStart && written.hooks.UserPromptSubmit);
  assert.deepEqual(json(claude + ".t3o.bak"), mine);

  await api.apply({ providers, instanceId: "claudeAgent", action: "uninstall" });
  assert.deepEqual(json(claude), mine);
  assert.equal((await states()).claudeAgent, "missing");
});

test("a changed script or entry needs repair, and repair does not duplicate", async () => {
  const { api, states, claude, dataDir, json, providers } = await installer();
  const act = (action) => api.apply({ providers, instanceId: "claudeAgent", action });
  await act("install");
  fs.appendFileSync(path.join(dataDir, "t3-orchestrator-role-hook.cjs"), "// edited");
  assert.equal((await states()).claudeAgent, "outdated");
  await act("install");
  assert.equal((await states()).claudeAgent, "installed");

  const settings = json(claude);
  delete settings.hooks.UserPromptSubmit;
  fs.writeFileSync(claude, JSON.stringify(settings));
  assert.equal((await states()).claudeAgent, "outdated");
  await act("install");
  assert.equal(json(claude).hooks.PreToolUse.length, 1);
  assert.equal((await states()).claudeAgent, "installed");
});

test("an unreadable configuration is never overwritten", async () => {
  const { api, states, claude, providers } = await installer();
  fs.mkdirSync(path.dirname(claude), { recursive: true });
  fs.writeFileSync(claude, "{ broken");
  assert.equal((await states()).claudeAgent, "invalid");
  await assert.rejects(api.apply({ providers, instanceId: "claudeAgent", action: "install" }), /not valid JSON/);
  assert.equal(fs.readFileSync(claude, "utf8"), "{ broken");
});

test("Codex reports missing approval until it records one", async () => {
  const { api, providers, codex } = await installer();
  await api.apply({ providers, instanceId: "codex", action: "install" });
  const read = async () => (await api.status({ providers }))[1];
  assert.equal((await read()).state, "installed");
  assert.equal((await read()).needsApproval, true);
  const config = ["session_start", "user_prompt_submit", "pre_tool_use"]
    .map((event) => `[hooks.state.'${codex}:${event}:0:0']\ntrusted_hash = "sha256:1"\n`).join("\n");
  fs.writeFileSync(path.join(path.dirname(codex), "config.toml"), config);
  assert.equal((await read()).needsApproval, false);
});

test("a provider with its own home folder is not managed", async () => {
  const { api, user, dataDir, providers } = await installer();
  const settings = path.resolve(dataDir, "../../../settings.json");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({
    providerInstances: { claudeAgent: { driver: "claudeAgent", config: { homePath: path.join(user, "other") } } },
  }));
  assert.equal((await api.status({ providers }))[0].state, "custom");
});

test("install refuses when Node is not available", async () => {
  const { api, providers } = await installer({ nodeAvailable: () => false });
  await assert.rejects(api.apply({ providers, instanceId: "claudeAgent", action: "install" }), /Node\.js/);
});

test("the installed command runs the installed script", async () => {
  const { api, providers, claude, json } = await installer();
  await api.apply({ providers, instanceId: "claudeAgent", action: "install" });
  const { command } = json(claude).hooks.SessionStart[0].hooks[0];
  const result = spawnSync(command, {
    shell: true, encoding: "utf8", input: JSON.stringify({ hook_event_name: "SessionStart" }),
  });
  assert.equal(result.status, 0, result.stderr);
});

test("settings offers the right actions for every provider state", () => {
  const root = path.join(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
  const program = manifest.entries.web.map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n");
  const { roleHookView } = new Function("host", program + "\nreturn { roleHookView };")(
    { register() {}, settings() {}, React: {}, h() {}, storage: {}, t3: {} });
  const actions = (state, extra) => roleHookView({ state, ...extra }).actions.map(([action, label]) => `${action}:${label}`);
  assert.deepEqual(actions("missing"), ["install:Install"]);
  assert.deepEqual(actions("outdated"), ["install:Repair", "uninstall:Uninstall"]);
  assert.deepEqual(actions("installed"), ["uninstall:Uninstall"]);
  for (const state of ["invalid", "custom", "unsupported"]) assert.deepEqual(actions(state), []);
  assert.match(roleHookView({ state: "installed", needsApproval: true }).text, /\/hooks/);
  assert.equal(roleHookView({ state: "invalid", message: "bad file" }).text, "bad file");
});
