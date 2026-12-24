const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");

const root = join(__dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const manifest = JSON.parse(read("plugin.json"));
const program = manifest.entries.web.map(read).join("\n");
const output = [
  "eligible",
  "rejectionDelay",
  "rememberRejection",
  "refreshRejections",
  "rowAvailable",
  "selectionFor",
  "recordedEffort",
  "subagentEffort",
  "fallbackLabel",
  "presets",
  "modes",
  "roles",
  "candidatesFor",
  "prepareTurn",
  "composerBridge",
  "ThreadControls",
  "validatePreset",
  "selectedRole",
  "defaultTarget",
  "roleFromTitle",
  "composerAttachGroup",
  "TargetPicker",
  "effortChoices",
  "environmentItem",
  "symbols",
  "switchModel",
  "modelOptions",
  "isEffort",
  "usePresetCatalog",
];
const registrations = [];
const settings = [];
let storedPresets;
const discoveredProviders = new Map();
const {
  eligible,
  rejectionDelay,
  rememberRejection,
  refreshRejections,
  rowAvailable,
  selectionFor,
  recordedEffort,
  subagentEffort,
  fallbackLabel,
  presets,
  modes,
  roles,
  candidatesFor,
  prepareTurn,
  composerBridge,
  ThreadControls,
  validatePreset,
  selectedRole,
  defaultTarget,
  roleFromTitle,
  composerAttachGroup,
  TargetPicker,
  effortChoices,
  environmentItem,
  symbols,
  switchModel,
  modelOptions,
  isEffort,
  usePresetCatalog,
} = compileFunction(`${program}\nreturn { ${output.join(", ")} };`, ["host"])({
  register: (slot, component) => registrations.push({ slot, component }),
  settings: (component) => settings.push(component),
  React: {
    useLayoutEffect() {},
    useEffect() {},
    useState: (value) => [typeof value === "function" ? value() : value, () => {}],
    useRef: (value) => ({ current: value }),
  },
  h: (tag, props, ...children) => ({ tag, props, children }),
  storage: { use: (key, fallback) => (key === "presets" && storedPresets ? storedPresets : fallback) },
  t3: {
    atoms: { environments: { providersByEnvironmentAtom: "providers", presentationsAtom: "presentations" } },
    useAtom: (atom) => atom === "providers" ? discoveredProviders : new Map(),
  },
});

function capability(id, values) {
  return { id, type: "select", options: values.map((value) => ({ id: value })) };
}

const catalog = [
  {
    instanceId: "claudeAgent",
    enabled: true,
    models: ["opus", "sonnet", "haiku"].map((model) => ({
      id: `claude-${model}-${model === "haiku" ? "5-5" : "5-6"}`,
      capabilities: { optionDescriptors: [capability("effort", ["low", "medium", "high"])] },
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
    models: [
      {
        id: "openrouter/deepseek/deepseek-v4.1-flash-1214",
        capabilities: { optionDescriptors: [capability("variant", ["none", "low", "high", "max"])] },
      },
    ],
  },
  {
    instanceId: "pi",
    enabled: true,
    models: [
      {
        id: "openrouter/deepseek/deepseek-v4.1-flash-1214",
        capabilities: { optionDescriptors: [capability("thinking", ["off", "low", "medium", "high", "max"])] },
      },
    ],
  },
  {
    instanceId: "antigravity",
    enabled: true,
    models: [
      "gemini-4-neon-high",
      "gemini-4-neon-xhigh",
      "gemini-4-carbon-high",
      "gemini-helium-high",
      "gemini-helium-medium",
      "gemini-helium-low",
      "gemini-4-hydrogen-high",
      "gemini-4-hydrogen-medium",
      "gemini-4-hydrogen-low",
      "claude-opus-5-5-max",
    ].map((id) => ({ id, capabilities: { optionDescriptors: [] } })),
  },
];

test("loads the packaged extension as the host does", () => {
  assert.equal(manifest.version, JSON.parse(read("package.json")).version);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].slot, "chat.overlay");
  assert.equal(settings.length, 1);
  assert.ok(read(manifest.entries.styles[0]).includes("t3-orchestrator-controls"));
});

test("discovers Pi models from the host, including models without thinking controls", () => {
  const reasoning = {
    slug: "example/reasoning",
    capabilities: { optionDescriptors: [capability("thinking", ["off", "low", "medium", "high"])] },
  };
  const plain = { slug: "example/plain" };
  discoveredProviders.set("local", [{
    instanceId: "pi",
    displayName: "Pi",
    models: [reasoning, plain, { slug: "example/embedding", supportsTextGeneration: false }],
  }, { instanceId: "disabled", enabled: false, models: [plain] }]);
  try {
    const { catalog } = usePresetCatalog();
    assert.deepEqual(catalog.map(({ instanceId }) => instanceId), ["pi"]);
    assert.deepEqual(catalog[0].models, [reasoning, plain]);
    assert.equal(isEffort(modelOptions(reasoning)[0]), true);
    const target = defaultTarget("pi", reasoning);
    assert.deepEqual(target.options, { thinking: "medium" });
    assert.equal(recordedEffort(selectionFor(target)), "Medium");
    const withoutThinking = defaultTarget("pi", plain);
    assert.deepEqual(withoutThinking.options, {});
    const lanes = { build: [target, withoutThinking] };
    const preset = validatePreset("Pi", lanes, {}, "pi-only", catalog);
    assert.deepEqual(candidatesFor(preset, "builder", catalog), lanes.build);
    assert.throws(() => validatePreset("Pi", { build: [{ ...target, options: {} }] }, {}, "pi-only", catalog),
      /explicit effort/);
  } finally {
    discoveredProviders.clear();
  }
});

test("every preset can prepare a turn in each mode using its exact catalog options", () => {
  for (const preset of Object.keys(presets)) {
    for (const mode of Object.keys(modes)) {
      const turn = prepareTurn(mode, preset, catalog);
      if (preset !== "antigravity-only") assert.ok(Object.keys(turn.parent.options).length);
      assert.ok(!Object.values(turn.parent.options).includes("auto"));
      assert.equal(turn.policy, undefined);
      assert.equal(turn.prompt, undefined);
    }
  }
  assert.deepEqual(prepareTurn("builder", "deepseek-pi-only", catalog).parent, {
    instanceId: "pi",
    model: "openrouter/deepseek/deepseek-v4.1-flash-1214",
    options: { thinking: "max" },
  });
  assert.deepEqual(prepareTurn("explorer", "deepseek-pi-only", catalog).parent, {
    instanceId: "pi",
    model: "openrouter/deepseek/deepseek-v4.1-flash-1214",
    options: { thinking: "high" },
  });
});

test("Antigravity roles use exact model variants and preserve the fallback order", () => {
  const preset = presets["antigravity-only"];
  const expected = {
    router: ["gemini-4-neon-high", "gemini-4-carbon-high"],
    quick: ["gemini-helium-medium", "gemini-4-hydrogen-medium"],
    build: ["gemini-helium-high", "gemini-4-hydrogen-high"],
    reasoning: ["gemini-4-neon-xhigh", "gemini-4-carbon-high"],
    review: ["gemini-4-carbon-high", "claude-opus-5-5-max"],
    lookup: ["gemini-helium-low", "gemini-4-hydrogen-low"],
    docs: ["gemini-4-hydrogen-medium", "gemini-helium-medium"],
    visual: ["gemini-4-neon-high", "gemini-4-carbon-high"],
  };
  for (const [role, [lane]] of Object.entries(roles)) {
    const routes = candidatesFor(preset, role, catalog);
    assert.deepEqual(routes.map(({ model }) => model), expected[lane]);
    assert.ok(routes.every(target => target.instanceId === "antigravity" && !Object.keys(target.options).length));
    const partial = catalog.map(provider => ({
      ...provider, models: provider.models.filter(model => model.id !== routes[0].model),
    }));
    assert.deepEqual(candidatesFor(preset, role, partial), [routes[1]]);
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
    for (const target of Object.values(preset.lanes)
      .flat()
      .filter((target) => target.model.includes("sonnet"))) {
      assert.equal(target.options.effort, "medium");
    }
  }
  assert.deepEqual(prepareTurn("builder", "codex-only", catalog).parent.options, {
    reasoningEffort: "high",
    serviceTier: "priority",
  });
  assert.equal(prepareTurn("builder", "deepseek-opencode-only", catalog).parent.options.variant, "max");
});

test("bound lookup and versioned docs use separate effort settings", () => {
  assert.equal(candidatesFor(presets["codex-only"], "explorer", catalog)[0].options.reasoningEffort, "low");
  assert.equal(candidatesFor(presets["codex-only"], "librarian", catalog)[0].options.reasoningEffort, "medium");
  assert.equal(candidatesFor(presets["claude-only"], "librarian", catalog)[0].options.effort, "medium");
  assert.match(roles.librarian[2], /Context7 first/);
});

test("mixed fallbacks honor the configured order and skip a missing exact option", () => {
  const preset = presets["mixed-claude-codex"];
  assert.deepEqual(
    candidatesFor(preset, "planner", catalog).map((target) => target.model),
    ["claude-opus-5-6", "gpt-6.3-astra"]
  );
  const partial = structuredClone(catalog);
  partial[0].enabled = false;
  assert.equal(prepareTurn("builder", "mixed-claude-codex", partial).parent.model, "gpt-6.2-sol");
  partial[1].models.find(({ id }) => id === "gpt-6.2-sol").capabilities.optionDescriptors[1].options.pop();
  assert.throws(() => prepareTurn("builder", "mixed-claude-codex", partial), /no exact target/);
});

test("capability snapshots can veto unavailable children without blocking parent selection", () => {
  const normalized = [
    {
      providerInstanceId: "codex",
      canRunChildTask: false,
      models: [
        {
          id: "gpt-6.2-sol",
          options: [
            { id: "reasoningEffort", values: ["medium", "high"] },
            { id: "serviceTier", values: ["priority"] },
          ],
        },
      ],
    },
  ];
  assert.equal(candidatesFor(presets["codex-only"], "builder", normalized).length, 0);
  assert.equal(prepareTurn("builder", "codex-only", normalized).parent.model, "gpt-6.2-sol");
});

test("plan and quick choose native interaction modes", () => {
  const plan = prepareTurn("planner", "claude-only", catalog);
  assert.equal(plan.interaction, "plan");
  const quick = prepareTurn("quick", "claude-only", catalog);
  assert.equal(quick.interaction, "default");
  assert.throws(() => prepareTurn("__proto__", "claude-only", catalog), /Choose a role/);
});

test("Default keeps native selection and sets native mode without writing prompt text", () => {
  const turn = prepareTurn("planner", "default", []);
  assert.equal(turn.parent, null);
  assert.equal(turn.interaction, "plan");
  assert.equal(turn.prompt, undefined);
});

test("the composer renders exactly two shared menus, including saved custom presets", async () => {
  storedPresets = { custom: { ...presets["claude-only"], label: "My preset" } };
  try {
    const menus = ThreadControls({ chat: { threadKey: "env:thread" }, bridge: {} }).children.filter(
      (child) => child?.tag?.name === "Dropdown"
    );
    assert.deepEqual(
      menus.map((menu) => menu.props.label),
      ["Orchestrator role", "Orchestrator preset"]
    );
    assert.ok(menus[0].props.items.some((item) => item.icon === "librarian"));
    assert.deepEqual(
      menus[1].props.items.map((item) => item.id),
      ["default", "custom"]
    );
    assert.equal(selectedRole({ mode: "build" }), "builder");
    assert.equal(selectedRole({ role: "librarian", mode: "build" }), "librarian");
  } finally {
    storedPresets = undefined;
  }
});

test("a saved preset can route a specialist directly and validates explicit effort", () => {
  const lanes = structuredClone(presets["codex-only"].lanes);
  const preset = validatePreset("Research", lanes, presets, "custom", catalog);
  const turn = prepareTurn("librarian", "custom", catalog, { custom: preset });
  assert.equal(turn.parent.model, "gpt-6-luna");
  assert.throws(() => validatePreset("Codex", lanes, presets, "custom", catalog), /already exists/);
  lanes.docs[0].options.reasoningEffort = "auto";
  assert.throws(() => validatePreset("Research", lanes, presets, "custom", catalog), /explicit effort/);
  assert.throws(() => prepareTurn("librarian", "custom", catalog, {}), /Choose a role and preset/);
});

test("settings can add, edit, and remove a preset while retaining the built-in presets", async () => {
  const states = [];
  let cursor = 0;
  let stored;
  let confirmDelete = false;
  let renderSettings;
  compileFunction(program, ["host"])({
    register() {},
    settings: (component) => {
      renderSettings = component;
    },
    React: {
      useState(initial) {
        const index = cursor++;
        if (!Object.hasOwn(states, index)) states[index] = typeof initial === "function" ? initial() : initial;
        return [
          states[index],
          (value) => {
            states[index] = value;
          },
        ];
      },
    },
    h: (tag, props, ...children) => ({ tag, props, children: children.flat(Infinity) }),
    chat: { last: () => ({ environmentId: "env" }) },
    t3: {
      atoms: { environments: { providersByEnvironmentAtom: {} } },
      useAtom: () => new Map([["env", catalog]]),
    },
    confirm: async () => confirmDelete,
    server: { call: async name => assert.equal(name, "mobile.catalog") },
    storage: {
      use: (key, fallback) => stored ?? fallback,
      get: (key, fallback) => stored ?? fallback,
      set: async (key, value) => {
        stored = value;
      },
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
    const scope = presetId ? find(tree, (item) => item.props?.className === "t3o-preset-card" && item.props.key === presetId) : tree;
    const node = find(
      scope,
      (item) =>
        (item.tag === tag || item.tag?.name === tag) &&
        (!label || item.children.includes(label) || item.props?.["aria-label"] === label)
    );
    assert.ok(node, label ?? tag);
    return node.props;
  }
  const change = (value) => ({ target: { value } });
  const submit = () =>
    control("form", null, states.find((s) => s?.lanes)?.id || undefined).onSubmit({ preventDefault() {} });

  cursor = 0;
  const initial = renderSettings();
  const disclosures = initial.children.filter((child) => child?.props?.className === "t3o-preset-card")
    .map(card => card.children[0]);
  assert.equal(disclosures.length, 6);
  assert.ok(disclosures.every((item) => item.props.open === true));
  assert.equal(
    find(initial, (item) => item.tag === "select"),
    undefined
  );
  control("button", "Add preset").onClick();
  control("input").onChange(change("Docs"));
  await submit();
  const id = Object.keys(stored).find((key) => stored[key].label === "Docs");
  assert.ok(id);
  assert.deepEqual(stored[id].lanes, presets["claude-only"].lanes);

  control("button", "Edit preset", id).onClick({ preventDefault() {} });
  control("input").onChange(change("Docs revised"));
  const lanes = structuredClone(stored[id].lanes);
  lanes.docs = [lanes.lookup[0]];
  control("PresetTable", null, id).edit("docs", lanes.docs);
  await submit();
  assert.equal(stored[id].label, "Docs revised");
  assert.equal(stored[id].lanes.docs[0].options.effort, "low");

  await control("button", "Remove preset", id).onClick({ preventDefault() {} });
  assert.ok(stored[id]);
  confirmDelete = true;
  await control("button", "Remove preset", id).onClick({ preventDefault() {} });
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
});

test("model defaults and save validation handle native Fast and model-specific effort choices", () => {
  const fastClaude = {
    id: "claude-opus-5-6",
    capabilities: {
      optionDescriptors: [
        capability("effort", ["auto", "high", "max"]),
        { id: "fastMode", type: "boolean", defaultValue: false },
      ],
    },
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
    {
      id: "sol",
      name: "Sol",
      options: [
        capability("reasoningEffort", ["medium", "high"]),
        capability("serviceTier", ["default", "priority", "ultrafast"]),
      ],
    },
    {
      id: "astra",
      name: "Astra",
      options: [
        capability("reasoningEffort", ["low", "max"]),
        capability("serviceTier", ["default", "priority"]),
        capability("responseMode", ["concise", "detailed"]),
      ],
    },
  ];
  const providers = [{ instanceId: "codex", displayName: "Codex", models }, catalog[2]];
  let target = { instanceId: "codex", model: "sol", options: { reasoningEffort: "high", serviceTier: "ultrafast" } };
  const picker = TargetPicker({ target, providers, close() {}, change() {} });
  const rows = picker.children[1].children[0];
  assert.deepEqual(
    rows.map((row) => row.props.key),
    ["sol", "astra"]
  );
  assert.equal(JSON.stringify(picker).includes("Ultrafast"), false);
  const changed = switchModel(target, models[1]);
  assert.deepEqual(changed.options, { reasoningEffort: "low", serviceTier: "default", responseMode: "concise" });
  assert.equal(
    switchModel({ ...target, options: { serviceTier: "priority" } }, models[1]).options.serviceTier,
    "priority"
  );
});

test("OpenCode reasoning uses variant on the wire and Claude speed uses named choices", () => {
  const model = catalog[2].models[0];
  assert.ok(isEffort(modelOptions(model)[0]));
  assert.equal(modelOptions(model)[0].id, "variant");
  const options = modelOptions({
    options: [
      { id: "fastMode", type: "boolean" },
      { id: "other", type: "boolean" },
    ],
  });
  assert.deepEqual(
    options.map((o) => o.choices.map((c) => c.label)),
    [["Standard", "Fast"]]
  );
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
    parentElement: { querySelectorAll: () => items.map(() => ({setAttribute() {}, removeAttribute() {}})) },
    style: { setProperty() {}, removeProperty() {} },
    querySelector: () => null,
    releasePointerCapture: () => {
      captured = null;
    },
    setPointerCapture: (id) => {
      captured = id;
    },
    hasPointerCapture: (id) => captured === id,
  };
  const pointer = { currentTarget: rail, button: 0, isPrimary: true, pointerId: 1, clientY: 0, preventDefault() {} };
  track.onPointerMove(pointer);
  track.onPointerDown(pointer);
  track.onPointerUp({ ...pointer, type: "pointerup" });
  track.onPointerDown(pointer);
  track.onPointerMove({ ...pointer, clientY: 150 });
  assert.deepEqual(selected, ["max"]);
  track.onPointerUp({ ...pointer, type: "pointerup", clientY: 150 });
  assert.deepEqual(selected, ["max", "medium"]);
  let focus = 1;
  const buttons = items.map((_, i) => ({
    focus: () => {
      focus = i;
    },
  }));
  for (const key of ["Home", "ArrowUp", "ArrowDown", "End"]) {
    group.props.onKeyDown({
      key,
      currentTarget: { querySelectorAll: () => buttons },
      target: buttons[focus],
      preventDefault() {},
      stopPropagation() {},
    });
  }
  assert.deepEqual(selected.slice(2), ["max", "high", "medium"]);
  assert.equal(focus, 2);
});

test("search Enter never submits a preset, including when there are no results", () => {
  const picker = TargetPicker({ target: presets["codex-only"].lanes.router[0], providers: catalog });
  const search = {};
  let prevented = 0,
    chosen = 0;
  const results = [];
  const enter = () =>
    picker.props.onKeyDown({
      key: "Enter",
      nativeEvent: {},
      target: search,
      currentTarget: { querySelector: () => search, querySelectorAll: () => results },
      preventDefault() {
        prevented++;
      },
    });
  enter();
  results.push({
    click() {
      chosen++;
    },
  });
  enter();
  assert.equal(prevented, 2);
  assert.equal(chosen, 1);
});

test("environment rows use native labels and display only the endpoint host", () => {
  const item = environmentItem("local", {
    entry: {
      target: {
        label: "Cabana WSL (Ubuntu)",
        httpBaseUrl: "http://127.0.0.1:3774/path?query=value",
      },
    },
  });
  assert.equal(item.label, "Cabana WSL (Ubuntu)");
  assert.equal(item.detail, "127.0.0.1:3774");
  assert.equal(item.icon, "linux");
  assert.equal(environmentItem("offline", null).label, "offline");
});

test("each built-in role and preset has a distinct glyph", () => {
  const ids = [...Object.keys(roles), ...Object.keys(presets)];
  assert.ok(ids.every((id) => symbols[id]));
  assert.equal(new Set(ids.map((id) => symbols[id])).size, ids.length);
});

test("send hook retains native selection in Default and resolves an explicit route for named presets", async () => {
  let route,
    saved = { role: "builder", preset: "default" };
  const chat = { threadKey: "env:thread", environmentId: "env", providers: catalog };

  let applied = null;
  const get = (key, fallback) => (key.startsWith("thread:") ? saved : fallback);
  const statusNotes = [];
  const component = compileFunction(program + "\nreturn ThreadControls;", ["host"])({
    register() {},
    settings() {},
    h: () => null,
    storage: {
      get,
      use: get,
      async set(key, value) {
        saved = value;
      },
    },
    React: {
      useLayoutEffect: (fn) => fn(),
      useState: (v) => [v, (note) => statusNotes.push(note)],
      useRef: (v) => ({ current: v }),
    },
    chat: { last: () => chat },
    server: {
      async call(name, scope) {
        assert.equal(scope.environmentId, "env");
        assert.equal(scope.threadId, "thread");
        if (name === "delegation.status") return { version: 1, compatible: true, policy: applied };
        assert.equal(name, "delegation.apply");
        applied = scope.policy;
      },
    },
  });
  component({
    chat,
    bridge: {
      sync() {},
      threadRef: () => ({ threadId: "thread" }),
      subscribeTurn(key, fn) {
        assert.equal(key, chat.threadKey);
        route = fn;
      },
    },
  });
  const selection = { instanceId: "codex", model: "gpt-6.3-astra", options: [] };
  assert.deepEqual(await route(selection), { interactionMode: "default" });
  saved = { role: "builder", preset: "codex-only" };
  const next = await route(selection);
  assert.equal(next.modelSelection.model, "gpt-6.2-sol");
  assert.deepEqual(next.modelSelection.options, [
    { id: "reasoningEffort", value: "high" },
    { id: "serviceTier", value: "priority" },
  ]);
  assert.equal(selection.model, "gpt-6.3-astra");
  assert.equal(next.message, undefined);
  assert.equal(statusNotes.at(-1), "gpt-6.2-sol · Effort: High");
  assert.equal(applied.label, "Codex");
  assert.deepEqual(applied.roles.Build[0], {
    providerInstanceId: "codex",
    model: "gpt-6.2-sol",
    options: { reasoningEffort: "high", serviceTier: "priority" },
  });
  applied = null; // Simulates a backend restart with no policy available.
  await route(selection);
  assert.equal(applied.label, "Codex");
  saved = { role: "builder", preset: "deepseek-opencode-only" };
  await route({ instanceId: "opencode", model: "openrouter/deepseek/deepseek-v4.1-flash-1214", options: [] });
  assert.match(statusNotes.at(-1), /Effort: Max$/);
  saved = { role: "builder" };
  await route({ instanceId: "opencode", model: "openrouter/deepseek/deepseek-v4.1-flash-1214", options: [] });
  assert.equal(saved.preset, "deepseek-opencode-only");
  assert.equal(applied.label, "DeepSeek (OpenCode)");
  saved = { role: "builder", preset: "default" };
  await route({ instanceId: "opencode", model: "openrouter/deepseek/deepseek-v4.1-flash-1214", options: [] });
  assert.equal(saved.preset, "deepseek-opencode-only");
  assert.equal(applied.label, "DeepSeek (OpenCode)");
  saved = { role: "builder", preset: "default", presetExplicit: true };
  await route(selection);
  assert.equal(applied, null);
});

test("usage windows block only matching models until the reset", () => {
  const targets = structuredClone(catalog);
  const codex = targets.find((p) => p.instanceId === "codex");
  const now = Date.now();
  codex.usageLimits = {
    windows: [{ usedPercent: 100, modelIds: ["gpt-6.2-sol"], resetsAt: new Date(now + 5000).toISOString() }],
  };
  const sol = presets["codex-only"].lanes.build[0];
  assert.equal(eligible(sol, targets, now), false);
  assert.equal(eligible(presets["codex-only"].lanes.review[0], targets, now), true);
  assert.equal(eligible(sol, targets, now + 5000), true);
  codex.status = "disabled";
  assert.equal(eligible(sol, targets, now + 5000), false);
});

test("model access and quota blocks exclude content refusals and unrelated errors", () => {
  const now = Date.now();
  assert.equal(rejectionDelay({ class: "usage_limit", resetAt: now + 1500 }, now), 1500);
  assert.equal(rejectionDelay({ code: "model_policy_denied" }), 300000);
  assert.equal(rejectionDelay({ status: 429, retryAfterMs: 300 }), 300);
  for (const code of ["safety_refusal", "content_policy_violation", "permission_denied", "unknown"])
    assert.equal(rejectionDelay({ code }), 0);
});

test("a fresh scoped usage snapshot clears a quota cooldown before its reported reset", () => {
  const targets = structuredClone(catalog);
  const codex = targets.find(p => p.instanceId === "codex");
  const now = Date.now();
  const resetAt = now + 3600000;
  const sol = presets["codex-only"].lanes.build[0];
  const astra = presets["codex-only"].lanes.review[0];
  codex.usageLimits = { windows: [
    { usedPercent: 100, modelIds: [sol.model], resetsAt: resetAt },
    { usedPercent: 30, modelIds: [astra.model], resetsAt: resetAt },
  ] };
  const blocks = new Map();
  const tried = new Set();
  rememberRejection(blocks, sol, { class: "usage_limit", resetAt }, targets, now);
  rememberRejection(blocks, astra, { code: "model_not_allowed" }, targets, now);
  codex.usageLimits.windows[1].usedPercent = 10;
  refreshRejections(blocks, targets, now + 1000);
  assert.equal(rowAvailable(sol, tried, blocks, now + 1000), false);
  codex.usageLimits.windows[0].usedPercent = 5;
  refreshRejections(blocks, targets, now + 2000);
  assert.equal(rowAvailable(sol, tried, blocks, now + 2000), true);
  assert.equal(rowAvailable(astra, tried, blocks, now + 2000), false);
  codex.usageLimits.windows = [];
  rememberRejection(blocks, sol, { class: "usage_limit", resetAt }, targets, now);
  refreshRejections(blocks, targets, now + 59999);
  assert.equal(rowAvailable(sol, tried, blocks, now + 59999), false);
  refreshRejections(blocks, targets, now + 60000);
  assert.equal(rowAvailable(sol, tried, blocks, now + 60000), true);
});

test("an ordered chain can skip two rejected targets and recover its primary", () => {
  const chain = [...presets["mixed-claude-codex"].lanes.build, presets["codex-only"].lanes.review[0]];
  const configs = { custom: { lanes: { build: chain } } };
  const choose = (skip) => prepareTurn("builder", "custom", catalog, configs, (t) => chain.indexOf(t) >= skip).parent;
  assert.equal(choose(2), chain[2]);
  assert.throws(() => choose(3), /no exact target/);
  assert.equal(choose(0), chain[0]);
  const previous = { ...chain[2], options: [{ id: "serviceTier", value: "priority" }] };
  assert.equal(
    selectionFor(chain[2], previous).options.some((o) => o.id === "serviceTier"),
    false
  );
});

test("detail labels use recorded effort and never infer missing effort", () => {
  assert.equal(recordedEffort({ options: [{ id: "reasoningEffort", value: "xhigh" }] }), "Extra high");
  assert.equal(recordedEffort({ options: [{ id: "variant", value: "max" }] }), "Max");
  assert.equal(recordedEffort({ options: [{ id: "variant", value: "fast" }] }), null);
  assert.equal(recordedEffort({ options: [{ id: "effort", value: "auto" }] }), null);
  assert.equal(recordedEffort(undefined), null);
  assert.equal(fallbackLabel(presets["codex-only"].lanes.build[0], catalog), "Codex Fallback");
  assert.equal(fallbackLabel(presets["deepseek-opencode-only"].lanes.build[0], catalog), "DeepSeek Fallback");
});

test("subagent effort prefers the launch record and only uses matching child options", () => {
  const launch = { instanceId: "codex", model: "gpt-6.2-sol" };
  const child = { ...launch, options: [{ id: "reasoningEffort", value: "high" }] };
  const row = { childShell: { modelSelection: child } };
  assert.equal(subagentEffort({ modelSelection: launch }, row), "High");
  assert.equal(
    subagentEffort({ modelSelection: { ...launch, options: [{ id: "reasoningEffort", value: "medium" }] } }, row),
    "Medium"
  );
  assert.equal(subagentEffort({ modelSelection: launch, model: "gpt-6.3-astra" }, row), null);
  assert.equal(subagentEffort({ modelSelection: launch, providerInstanceId: "opencode" }, row), null);
  assert.equal(subagentEffort({ modelSelection: launch }), null);
});
