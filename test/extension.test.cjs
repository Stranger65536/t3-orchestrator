const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");

const root = join(__dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const manifest = JSON.parse(read("plugin.json"));
const program = manifest.entries.web.map(read).join("\n");
const output = ["presets", "modes", "roles", "candidatesFor", "prepareTurn", "originalPrompt", "composerBridge", "ThreadControls", "validatePreset", "selectedRole", "defaultTarget", "roleFromTitle", "composerAttachGroup", "TargetPicker", "effortChoices", "environmentItem", "symbols","switchModel","modelOptions","isEffort"];
const registrations = [];
const settings = [];
let storedPresets;
const { presets, modes, roles, candidatesFor, prepareTurn, originalPrompt, composerBridge, ThreadControls, validatePreset, selectedRole, defaultTarget, roleFromTitle, composerAttachGroup, TargetPicker, effortChoices, environmentItem, symbols,switchModel,modelOptions,isEffort } = compileFunction(
  `${program}\nreturn { ${output.join(", ")} };`,
  ["host"],
)({
  register: (slot, component) => registrations.push({ slot, component }),
  settings: (component) => settings.push(component),
  React: { useState: (value) => [typeof value === "function" ? value() : value, () => {}], useRef: (value) => ({ current: value }) },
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

test("the composer renders exactly two shared menus, including saved custom presets", async () => {
  storedPresets = { custom: { ...presets["claude-only"], label: "My preset" } };
  try {
    const menus = ThreadControls({ chat: { threadKey: "env:thread" }, bridge: {} })
      .children.filter(child => child?.tag?.name === "Dropdown");
    assert.deepEqual(menus.map(menu=>menu.props.label), ["Orchestrator role","Orchestrator preset"]);
    assert.ok(menus[0].props.items.some(item=>item.icon==="librarian"));
    assert.deepEqual(menus[1].props.items.map((item) => item.id), ["custom"]);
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
  function control(tag, label, presetId) {
    cursor = 0;
    const tree = renderSettings();
    const scope = presetId ? find(tree, (item) => item.tag === "details" && item.props.key === presetId) : tree;
    const node = find(scope, (item) => (item.tag === tag || item.tag?.name === tag) && (!label || item.children.includes(label) || item.props?.["aria-label"] === label));
    assert.ok(node, label ?? tag);
    return node.props;
  }
  const change = (value) => ({ target: { value } });
  const submit = () => control("form",null, states.find(s=>s?.lanes)?.id || undefined).onSubmit({ preventDefault() {} });

  cursor = 0;
  const initial = renderSettings();
  const disclosures = initial.children.filter((child) => child?.tag === "details");
  assert.equal(disclosures.length, 4);
  assert.ok(disclosures.every((item) => item.props.open === true));
  assert.equal(find(initial, (item) => item.tag === "select"), undefined);
  control("button", "Add preset").onClick();
  control("input").onChange(change("Docs"));
  await submit();
  const id = Object.keys(stored).find((key) => stored[key].label === "Docs");
  assert.ok(id);
  assert.deepEqual(stored[id].lanes, presets["claude-only"].lanes);

  control("button", "Edit preset", id).onClick({preventDefault(){}});
  control("input").onChange(change("Docs revised"));
  const lanes = structuredClone(stored[id].lanes);
  lanes.docs = [lanes.lookup[0]];
  control("PresetTable", null, id).edit("docs", lanes.docs);
  await submit();
  assert.equal(stored[id].label, "Docs revised");
  assert.equal(stored[id].lanes.docs[0].options.effort, "low");

  await control("button", "Remove preset", id).onClick({preventDefault(){}});
  assert.ok(stored[id]);
  confirmDelete = true;
  await control("button", "Remove preset", id).onClick({preventDefault(){}});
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

test("the model picker replaces model-specific variants when the selected model changes", () => {
  const models = [
    { id: "sol", name: "Sol", options: [
      capability("reasoningEffort", ["medium", "high"]), capability("serviceTier", ["default", "priority", "ultrafast"]),
    ] },
    { id: "astra", name: "Astra", options: [
      capability("reasoningEffort", ["low", "max"]), capability("serviceTier", ["default", "priority"]),
      capability("responseMode", ["concise", "detailed"]),
    ] },
  ];
  const providers = [{ instanceId: "codex", displayName: "Codex", models }, catalog[2]];
  let target = { instanceId: "codex", model: "sol", options: { reasoningEffort: "high", serviceTier: "ultrafast" } };
  const picker=TargetPicker({target,providers,close(){},change(){}});
  const rows=picker.children[1].children[0];
  assert.deepEqual(rows.map(row=>row.props.key),["sol","astra"]);
  assert.equal(JSON.stringify(picker).includes("Ultrafast"),false);
  const changed=switchModel(target,models[1]);
  assert.deepEqual(changed.options,{reasoningEffort:"low",serviceTier:"default",responseMode:"concise"});
  assert.equal(switchModel({...target,options:{serviceTier:"priority"}},models[1]).options.serviceTier,"priority");
});

test("OpenCode reasoning uses variant on the wire and Claude speed uses named choices",()=>{
  const model=catalog[2].models[0];
  assert.ok(isEffort(modelOptions(model)[0]));
  assert.equal(modelOptions(model)[0].id,"variant");
  const options=modelOptions({options:[{id:"fastMode",type:"boolean"},{id:"other",type:"boolean"}]});
  assert.deepEqual(options.map(o=>o.choices.map(c=>c.label)),[["Standard","Fast"]]);
});

test("the composer selects the attachment group rather than the model cluster", () => {
  const right = { classList: { contains: () => false }, querySelector: () => ({}) };
  const attach = { classList: { contains: (name) => name === "me-2" }, querySelector: () => ({}) };
  assert.equal(composerAttachGroup({ querySelector: () => ({ children: [attach, right] }) }), attach);
  assert.equal(composerAttachGroup({ querySelector: () => ({ children: [right] }) }), null);
});

test("effort scrubbing clamps to catalog choices and keyboard focus follows selection", () => {
  const items = ["max", "high", "medium"].map((value) => ({ value, label: value }));
  const selected = [];
  const group = effortChoices("Effort", items, "high", (value) => selected.push(value));
  const track = group.children[0].props;
  let captured;
  const rail = {
    getBoundingClientRect: () => ({ top: 20, height: 96 }),
    parentElement:{querySelectorAll:()=>[]},style:{setProperty(){},removeProperty(){}},querySelector:()=>null,releasePointerCapture:()=>{captured=null},
    setPointerCapture: (id) => { captured = id; },
    hasPointerCapture: (id) => captured === id,
  };
  const pointer = { currentTarget: rail, button: 0, isPrimary: true, pointerId: 1, clientY: 0,preventDefault(){} };
  track.onPointerMove(pointer);
  track.onPointerDown(pointer);
  track.onPointerUp({...pointer,type:"pointerup"});
  track.onPointerDown(pointer);
  track.onPointerMove({ ...pointer, clientY: 150 });
  assert.deepEqual(selected,["max"]);
  track.onPointerUp({...pointer,type:"pointerup",clientY:150});
  assert.deepEqual(selected, ["max", "medium"]);
  let focus = 1;
  const buttons = items.map((_, i) => ({ focus: () => { focus = i; } }));
  for (const key of ["Home", "ArrowUp", "ArrowDown", "End"]) {
    group.props.onKeyDown({ key, currentTarget: { querySelectorAll: () => buttons },
      target: buttons[focus], preventDefault() {}, stopPropagation() {} });
  }
  assert.deepEqual(selected.slice(2), ["max", "high", "medium"]);
  assert.equal(focus, 2);
});

test("search Enter never submits a preset, including when there are no results", () => {
  const picker = TargetPicker({ target: presets["codex-only"].lanes.router[0], providers: catalog });
  const search = {};
  let prevented = 0, chosen = 0;
  const results = [];
  const enter = () => picker.props.onKeyDown({ key: "Enter", nativeEvent: {}, target: search,
    currentTarget: { querySelector: () => search, querySelectorAll: () => results },
    preventDefault() { prevented++; } });
  enter();
  results.push({ click() { chosen++; } });
  enter();
  assert.equal(prevented, 2);
  assert.equal(chosen, 1);
});

test("environment rows use native labels and display only the endpoint host", () => {
  const item = environmentItem("local", { entry: { target: {
    label: "Cabana WSL (Ubuntu)", httpBaseUrl: "http://127.0.0.1:3774/path?query=value",
  } } });
  assert.equal(item.label, "Cabana WSL (Ubuntu)");
  assert.equal(item.detail, "127.0.0.1:3774");
  assert.equal(item.icon, "linux");
  assert.equal(environmentItem("offline", null).label, "offline");
});

test("each built-in role and preset has a distinct glyph", () => {
  const ids = [...Object.keys(roles), ...Object.keys(presets)];
  assert.ok(ids.every(id => symbols[id]));
  assert.equal(new Set(ids.map(id => symbols[id])).size, ids.length);
});
