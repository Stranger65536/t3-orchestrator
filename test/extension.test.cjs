const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");

const root = join(__dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const manifest = JSON.parse(read("plugin.json"));
const program = manifest.entries.web.map(read).join("\n");
const output = ["presets", "modes", "roles", "candidatesFor", "prepareTurn", "originalPrompt", "composerBridge", "ThreadControls", "validatePreset", "selectedRole", "defaultTarget", "roleFromTitle", "composerAttachGroup"];
const registrations = [];
const settings = [];
let storedPresets;
const { presets, modes, roles, candidatesFor, prepareTurn, originalPrompt, composerBridge, ThreadControls, validatePreset, selectedRole, defaultTarget, roleFromTitle, composerAttachGroup } = compileFunction(
  `${program}\nreturn { ${output.join(", ")} };`,
  ["host"],
)({
  register: (slot, component) => registrations.push({ slot, component }),
  settings: (component) => settings.push(component),
  React: { useState: (value) => [value, () => {}], useRef: (value) => ({ current: value }) },
  h: (tag, props, ...children) => ({ tag, props, children }),
  storage: { use: (key, fallback) => key === "presets" && storedPresets ? storedPresets : fallback },
});

function capability(id, values) {
  return { id, type: "select", options: values.map((value) => ({ id: value })) };
}

const catalog = [
  {
    instanceId: "claudeAgent",
    enabled: true,
    models: ["opus", "sonnet", "haiku"].map((model) => ({
      id: `claude-${model}-5-5`, capabilities: { optionDescriptors: [capability("effort", ["low", "medium", "high"])] },
    })),
  },
  {
    instanceId: "codex",
    enabled: true,
    models: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna"].map((model) => ({
      id: model,
      capabilities: {
        optionDescriptors: [
          capability("reasoningEffort", ["low", "medium", "high"]),
          capability("serviceTier", ["default", "priority"]),
        ],
      },
    })),
  },
  {
    instanceId: "opencode",
    enabled: true,
    models: [{
      id: "openrouter/deepseek/deepseek-v4.1-flash-1214",
      capabilities: { optionDescriptors: [capability("variant", ["none", "low", "high", "max"])] },
    }],
  },
];

test("loads the packaged extension as the host does", () => {
  assert.equal(manifest.version, JSON.parse(read("package.json")).version);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].slot, "chat.overlay");
  assert.equal(settings.length, 1);
  assert.ok(read(manifest.entries.styles[0]).includes("t3-orchestrator-controls"));
});

test("every preset can prepare a turn in each mode using its exact catalog options", () => {
  for (const preset of Object.keys(presets)) {
    for (const mode of Object.keys(modes)) {
      const turn = prepareTurn(mode, preset, catalog, "Implement parser validation.");
      assert.ok(Object.keys(turn.parent.options).length);
      assert.ok(!Object.values(turn.parent.options).includes("auto"));
      assert.equal(originalPrompt(turn.prompt), "Implement parser validation.");
    }
  }
});

test("implementation uses stronger models and Sonnet always uses medium", () => {
  const buildRoles = ["builder", "test-engineer", "build-helper", "npm-helper", "ci-helper"];
  for (const preset of Object.values(presets)) {
    for (const role of buildRoles) {
      const targets = candidatesFor(preset, role, catalog);
      assert.ok(targets.length);
      assert.ok(targets.every((target) => !target.model.includes("haiku") && !target.model.includes("luna")));
    }
    for (const target of Object.values(preset.lanes).flat().filter((target) => target.model.includes("sonnet"))) {
      assert.equal(target.options.effort, "medium");
    }
  }
  assert.deepEqual(prepareTurn("builder", "codex-only", catalog, "Build.").parent.options, {
    reasoningEffort: "high", serviceTier: "priority",
  });
  assert.equal(prepareTurn("builder", "deepseek-opencode-only", catalog, "Build.").parent.options.variant, "max");
});

test("bound lookup and versioned docs use separate effort settings", () => {
  assert.equal(candidatesFor(presets["codex-only"], "explorer", catalog)[0].options.reasoningEffort, "low");
  assert.equal(candidatesFor(presets["codex-only"], "librarian", catalog)[0].options.reasoningEffort, "medium");
  assert.equal(candidatesFor(presets["claude-only"], "librarian", catalog)[0].options.effort, "medium");
  assert.match(roles.librarian[2], /Context7 first/);
});

test("mixed fallbacks honor the configured order and skip a missing exact option", () => {
  const preset = presets["mixed-claude-codex"];
  assert.deepEqual(candidatesFor(preset, "planner", catalog).map((target) => target.model), ["claude-opus-5-5", "gpt-6.3-astra"]);
  const partial = structuredClone(catalog);
  partial[0].enabled = false;
  assert.equal(prepareTurn("builder", "mixed-claude-codex", partial, "Build.").parent.model, "gpt-6.2-sol");
  partial[1].models.find(({ id }) => id === "gpt-6.2-sol").capabilities.optionDescriptors[1].options.pop();
  assert.throws(() => prepareTurn("builder", "mixed-claude-codex", partial, "Build."), /no exact target/);
});

test("capability snapshots can veto unavailable children without blocking parent selection", () => {
  const normalized = [{
    providerInstanceId: "codex",
    canRunChildTask: false,
    models: [{ id: "gpt-6.2-sol", options: [
      { id: "reasoningEffort", values: ["medium", "high"] },
      { id: "serviceTier", values: ["priority"] },
    ] }],
  }];
  assert.equal(candidatesFor(presets["codex-only"], "builder", normalized).length, 0);
  assert.equal(prepareTurn("builder", "codex-only", normalized, "Build.").parent.model, "gpt-6.2-sol");
});

test("plan and quick use bounded specialist sets and re-preparation replaces the header", () => {
  const plan = prepareTurn("planner", "claude-only", catalog, "Plan a change.");
  assert.equal(plan.interaction, "plan");
  assert.match(plan.prompt, /librarian \[Librarian\] \(docs\)/);
  assert.doesNotMatch(plan.prompt, /^builder \[/m);
  const quick = prepareTurn("quick", "claude-only", catalog, plan.prompt);
  assert.equal(quick.interaction, "default");
  assert.equal(quick.prompt.match(/T3 Orchestrator turn policy/g).length, 1);
  assert.match(quick.prompt, /^builder \[/m);
  assert.doesNotMatch(quick.prompt, /^plan-reviewer \[/m);
  assert.throws(() => prepareTurn("__proto__", "claude-only", catalog, "Task"), /Choose a role/);
  assert.throws(() => prepareTurn("planner", "claude-only", catalog, " "), /Enter a task/);
});

function fakeComposer({ wrongSelection = false, redirected = false } = {}) {
  const draftKey = redirected ? "unsent" : "env:thread";
  const draftsByThreadKey = {
    [draftKey]: {
      prompt: "Plan parser validation.",
      files: [{ id: "keep" }],
      modelSelectionByProvider: {
        codex: { model: "gpt-6.2-sol", options: [{ id: "unrelated", value: true }] },
      },
    },
    "other:thread": { prompt: "Keep this draft." },
  };
  const draft = draftsByThreadKey[draftKey];
  const state = {
    draftsByThreadKey,
    getDraftIdByRef: () => redirected ? draftKey : null,
    setModelSelection(ref, selection) {
      assert.deepEqual(ref, { environmentId: "env", threadId: "thread" });
      if (wrongSelection) return;
      draft.activeProvider = selection.instanceId;
      draft.modelSelectionByProvider[selection.instanceId] = selection;
    },
    setInteractionMode(ref, mode) { draft.interactionMode = mode; },
    setPrompt(ref, prompt) { draft.prompt = prompt; },
  };
  const bridge = composerBridge({
    as: { getState: () => state },
    mO: ({ environmentId, threadId }) => `${environmentId}:${threadId}`,
    hR: () => ({ createPortal() {} }),
  });
  const ref = bridge.threadRef({ environmentId: "env", threadKey: "env:thread" });
  return { bridge, ref, state, draft };
}

test("stages the exact model, mode and prompt while preserving attachments and unrelated drafts", () => {
  const { bridge, ref, state, draft } = fakeComposer({ redirected: true });
  const turn = prepareTurn("builder", "codex-only", catalog, draft.prompt);
  bridge.stage(ref, turn);
  assert.equal(draft.prompt, turn.prompt);
  assert.equal(draft.interactionMode, "default");
  assert.deepEqual(draft.modelSelectionByProvider.codex.options, [
    { id: "unrelated", value: true }, { id: "reasoningEffort", value: "high" },
    { id: "serviceTier", value: "priority" },
  ]);
  assert.deepEqual(draft.files, [{ id: "keep" }]);
  assert.equal(state.draftsByThreadKey["other:thread"].prompt, "Keep this draft.");
  assert.throws(() => bridge.threadRef({ environmentId: "env", threadKey: "other:thread" }), /Open a T3 thread/);
});

test("a rejected model selection does not stage the prompt", () => {
  const { bridge, ref, draft } = fakeComposer({ wrongSelection: true });
  assert.throws(() => bridge.stage(ref, prepareTurn("planner", "codex-only", catalog, draft.prompt)), /did not retain/);
  assert.equal(draft.prompt, "Plan parser validation.");
  assert.throws(() => composerBridge({}), /supported composer interface/);
});

test("the composer renders exactly Role and Preset, including saved custom presets", () => {
  storedPresets = { custom: { ...presets["claude-only"], label: "My preset" } };
  try {
    const selects = ThreadControls({ chat: { threadKey: "env:thread" }, bridge: {} })
      .children.filter((child) => child && child.tag === "select");
    assert.deepEqual(selects.map((select) => select.props["aria-label"]), ["Orchestrator role", "Orchestrator preset"]);
    assert.ok(selects[0].children.flat().some((child) => child.props.value === "librarian"));
    assert.deepEqual(selects[1].children.flat().map((child) => child.props.value), ["", "custom"]);
    assert.equal(selectedRole({ mode: "build" }), "builder");
    assert.equal(selectedRole({ role: "librarian", mode: "build" }), "librarian");
  } finally {
    storedPresets = undefined;
  }
});

test("a saved preset can route a specialist directly and validates explicit effort", () => {
  const lanes = structuredClone(presets["codex-only"].lanes);
  const preset = validatePreset("Research", lanes, presets, "custom", catalog);
  const turn = prepareTurn("librarian", "custom", catalog, "Check dependency docs.", { custom: preset });
  assert.equal(turn.parent.model, "gpt-6-luna");
  assert.match(turn.prompt, /Context7 first/);
  assert.throws(() => validatePreset("Codex only", lanes, presets, "custom", catalog), /already exists/);
  lanes.docs[0].options.reasoningEffort = "auto";
  assert.throws(() => validatePreset("Research", lanes, presets, "custom", catalog), /explicit effort/);
  assert.throws(() => prepareTurn("librarian", "custom", catalog, "Check docs.", {}), /Choose a role and preset/);
});

test("settings can add, edit, and remove a preset while retaining the built-in presets", async () => {
  const states = [];
  let cursor = 0;
  let stored;
  let confirmDelete = false;
  let renderSettings;
  compileFunction(program, ["host"])({
    register() {},
    settings: (component) => { renderSettings = component; },
    React: {
      useState(initial) {
        const index = cursor++;
        if (!Object.hasOwn(states, index)) states[index] = typeof initial === "function" ? initial() : initial;
        return [states[index], (value) => { states[index] = value; }];
      },
    },
    h: (tag, props, ...children) => ({ tag, props, children: children.flat(Infinity) }),
    chat: { last: () => ({ environmentId: "env" }) },
    t3: {
      atoms: { environments: { providersByEnvironmentAtom: {} } },
      useAtom: () => new Map([["env", catalog]]),
    },
    confirm: async () => confirmDelete,
    storage: {
      use: (key, fallback) => stored ?? fallback,
      get: (key, fallback) => stored ?? fallback,
      set: async (key, value) => { stored = value; },
    },
  });

  function find(tree, predicate) {
    if (!tree || typeof tree !== "object") return undefined;
    if (predicate(tree)) return tree;
    return tree.children.map((child) => find(child, predicate)).find(Boolean);
  }
  function control(tag, label) {
    cursor = 0;
    const tree = renderSettings();
    const node = find(tree, (item) => (item.tag === tag || item.tag?.name === tag) && (!label || item.children.includes(label)));
    assert.ok(node, label ?? tag);
    return node.props;
  }
  const change = (value) => ({ target: { value } });
  const submit = () => control("form").onSubmit({ preventDefault() {} });

  control("button", "Add preset").onClick();
  control("input").onChange(change("Docs"));
  await submit();
  const id = Object.keys(stored).find((key) => stored[key].label === "Docs");
  assert.ok(id);
  assert.deepEqual(stored[id].lanes, presets["claude-only"].lanes);

  control("button", "Edit preset").onClick();
  control("input").onChange(change("Docs revised"));
  const lanes = structuredClone(stored[id].lanes);
  lanes.docs = [lanes.lookup[0]];
  control("PresetTable").edit("docs", lanes.docs);
  await submit();
  assert.equal(stored[id].label, "Docs revised");
  assert.equal(stored[id].lanes.docs[0].options.effort, "low");

  await control("button", "Remove preset").onClick();
  assert.ok(stored[id]);
  confirmDelete = true;
  await control("button", "Remove preset").onClick();
  assert.deepEqual(stored, presets);
});

test("a native role fills the picker and recognized subagent titles carry their role", () => {
  const native = { modelSelection: { options: [{ id: "agent", value: "explorer" }] } };
  assert.equal(selectedRole({}, native), "explorer");
  assert.equal(selectedRole({}, { ...native, title: "[Librarian] Check API docs" }), "librarian");
  assert.equal(selectedRole({ role: "builder" }, native), "builder");
  assert.equal(selectedRole({}, { interactionMode: "plan" }), "planner");
  assert.equal(selectedRole({}), "orchestrator");
  assert.equal(roleFromTitle("Work that mentions [Librarian] later"), null);
  assert.match(prepareTurn("orchestrator", "claude-only", catalog, "Task").prompt, /Set the child title to the exact role label/);
});

test("model defaults and save validation handle native Fast and model-specific effort choices", () => {
  const fastClaude = {
    id: "claude-opus-5-5",
    capabilities: { optionDescriptors: [
      capability("effort", ["auto", "high", "max"]),
      { id: "fastMode", type: "boolean", defaultValue: false },
    ] },
  };
  const live = [{ instanceId: "claudeAgent", models: [fastClaude] }];
  const target = defaultTarget("claudeAgent", fastClaude);
  assert.deepEqual(target.options, { effort: "high", fastMode: false });
  const lanes = { build: [{ ...target, options: { effort: "max", fastMode: true } }] };
  assert.deepEqual(validatePreset("Fast review", lanes, {}, "custom", live), { label: "Fast review", lanes });
  lanes.build[0].options.effort = "medium";
  assert.throws(() => validatePreset("Fast review", lanes, {}, "custom", live), /unavailable model or option/);
});

test("the composer selects the attachment group rather than the model cluster", () => {
  const right = { classList: { contains: () => false }, querySelector: () => ({}) };
  const attach = { classList: { contains: (name) => name === "me-2" }, querySelector: () => ({}) };
  assert.equal(composerAttachGroup({ querySelector: () => ({ children: [attach, right] }) }), attach);
  assert.equal(composerAttachGroup({ querySelector: () => ({ children: [right] }) }), null);
});
