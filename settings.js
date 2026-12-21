const laneLabels = {
  router: "Orchestration",
  quick: "Quick",
  build: "Implementation",
  reasoning: "Planning and reasoning",
  review: "Review",
  lookup: "Repository lookup",
  docs: "Documentation",
  visual: "Visual review",
};
const effortOptionIds = new Set(["effort", "reasoningEffort", "variant"]);

const threadOptionIds = new Set(["agent", "role", "cyberAccessProgram"]);
const optionLabels = {
  effort: "Effort",
  reasoningEffort: "Effort",
  variant: "Variant",
  serviceTier: "Speed",
  fastMode: "Fast mode",
  fast: "Fast mode",
  speed: "Speed",
};
const effortOrder = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "ultrathink", "persistent"];

function choiceLabel(value) {
  if (value === "priority") return "Fast";
  if (value === "default") return "Standard";
  if (value === "xhigh") return "Extra high";
  if (value === true) return "On";
  if (value === false) return "Off";
  return typeof value === "string" ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function isEffort(option) {
  return (
    option.id === "effort" ||
    option.id === "reasoningEffort" ||
    (option.id === "variant" && option.choices.some((c) => effortOrder.includes(c.value) && c.value !== "none"))
  );
}

function optionChoices(model, descriptor) {
  return optionValues(model, descriptor.id)
    .filter((value) => value !== "auto" && value !== "t3:default" && value !== "")
    .map((value) => {
      if (typeof value === "boolean" && /^(fastMode|fast)$/i.test(descriptor.id)) {
        return { value, label: value ? "Fast" : "Standard" };
      }
      const label = descriptor.options?.find(({ id }) => id === value)?.label;
      return { value, label: label && label !== value ? label : choiceLabel(value) };
    });
}

function modelOptions(model) {
  if (!model) return [];
  return (model.capabilities?.optionDescriptors ?? model.options ?? [])
    .filter((option) => !threadOptionIds.has(option.id))
    .map((option) => ({ ...option, choices: optionChoices(model, option) }))
    .filter(
      (option) => option.choices.length && !option.choices.every((c) => /^(yes|no|on|off|true|false)$/i.test(c.label))
    );
}

function defaultTarget(instanceId, model) {
  const options = {};
  for (const option of modelOptions(model)) {
    const values = option.choices.map(({ value }) => value);
    const candidates = [
      option.default,
      option.defaultValue,
      option.options?.find(({ isDefault }) => isDefault)?.id,
      effortOptionIds.has(option.id) ? "medium" : "default",
    ];
    options[option.id] = candidates.find((value) => values.includes(value)) ?? values[0];
  }
  return { instanceId, model: model.id ?? model.slug, options };
}

function validatePreset(label, lanes, current, id, catalog) {
  const name = label.trim();
  if (!name || name.length > 60) throw new Error("Enter a preset name between 1 and 60 characters.");
  if (
    Object.entries(current).some(([key, value]) => key !== id && value.label.toLowerCase() === name.toLowerCase())
  ) {
    throw new Error("A preset with that name already exists.");
  }
  for (const [lane, targets] of Object.entries(lanes)) {
    for (const target of targets) {
      const selected = Object.entries(target.options).filter(([key]) => effortOptionIds.has(key));
      if (
        selected.length === 0 ||
        selected.some(([, value]) => !value || value === "auto" || value === "t3:default")
      ) {
        throw new Error(`${laneLabels[lane]} needs an explicit effort or variant.`);
      }
      if (
        !matchesTarget(target, catalog, false) &&
        !current[id]?.lanes[lane]?.some((old) => JSON.stringify(old) === JSON.stringify(target))
      ) {
        throw new Error(`${laneLabels[lane]} has an unavailable model or option. Replace or remove that target.`);
      }
    }
  }
  if (!Object.values(lanes).some((targets) => targets.length > 0)) {
    throw new Error("Add at least one model target.");
  }
  return { label: name, lanes };
}

function environmentItem(id, presentation) {
  const target = presentation?.entry?.target;
  const label = target?.label || presentation?.serverConfig?.environment?.label || id;
  let detail;
  try {
    detail = new URL(target?.httpBaseUrl ?? target?.wsBaseUrl ?? target?.endpoint?.httpBaseUrl).host;
  } catch {}
  return {
    id,
    label,
    detail,
    icon: /linux|wsl/i.test(label + presentation?.serverConfig?.environment?.platform) ? "linux" : "server",
  };
}

function usePresetCatalog() {
  const atoms = host.t3.atoms.environments;
  const map = host.t3.useAtom(atoms.providersByEnvironmentAtom) ?? new Map();
  const presentations = host.t3.useAtom(atoms.presentationsAtom);
  const [environment, setEnvironment] = React.useState("");
  const environmentId = map.has(environment) ? environment : "";
  const environments = [
    { id: "", label: "All environments", icon: "layers" },
    ...[...map.keys()].map((id) => environmentItem(id, presentations?.get(id))),
  ];
  const merged = new Map();
  for (const providers of environmentId ? [map.get(environmentId)] : map.values()) {
    for (const provider of providers) {
      if (provider.enabled === false) continue;
      const id = providerId(provider);
      if (!merged.has(id)) merged.set(id, { ...provider, models: [] });
      const models = merged.get(id).models;
      for (const model of supportedModels(provider)) {
        if (!models.some((m) => modelId(m) === modelId(model))) models.push(model);
      }
    }
  }
  return { environments, environmentId, catalog: [...merged.values()], setEnvironment };
}

function providerId(provider) {
  return provider.instanceId ?? provider.providerInstanceId;
}

function providerLabel(provider) {
  return provider.name ?? provider.displayName ?? providerId(provider);
}

function supportedModels(provider) {
  return (provider?.models ?? []).filter((model) => modelOptions(model).some(({ id }) => effortOptionIds.has(id)));
}

function modelId(model) {
  return model.id ?? model.slug;
}

function modelLabel(model) {
  return model.name ?? model.label ?? modelId(model);
}

// A small continuous noise field rises through the fill. The thumb and tick
// marks remain separate, so rendering never moves a pointer target.
function EffortFire() {
  const ref = React.useRef(null);
  React.useEffect(() => {
    const canvas = ref.current;
    const context = canvas.getContext("2d");
    if (!context) return;
    const rail = canvas.closest(".t3-orchestrator-track");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const w = canvas.width,
      h = canvas.height;
    const frame = context.createImageData(w, h);
    const grid = Float32Array.from({ length: 4096 }, () => Math.random() - 0.5);
    const smooth = (x) => x * x * (3 - 2 * x);
    function noise(x, y) {
      const i = Math.floor(x),
        j = Math.floor(y),
        u = smooth(x - i),
        v = smooth(y - j);
      const a = (j * 64 + i) & 4095;
      return (
        (1 - v) * ((1 - u) * grid[a] + u * grid[(a + 1) & 4095]) +
        v * ((1 - u) * grid[(a + 64) & 4095] + u * grid[(a + 65) & 4095])
      );
    }
    let id,
      last = 0,
      phase = 0;
    function draw(time) {
      if (!motion.matches) id = requestAnimationFrame(draw);
      if (last && time - last < 30) return;
      const heat = Number(rail.style.getPropertyValue("--drag-heat") || rail.style.getPropertyValue("--heat"));
      phase += Math.min(time - last, 60) * (0.0014 + 0.002 * heat);
      last = time;
      for (let y = 0; y < h; y++) {
        const rise = y / 24 + phase;
        const drift = noise(phase * 0.47, rise * 0.68) * 0.52;
        for (let x = 0; x < w; x++) {
          const u = x / w;
          const curl = noise(u * 3 + phase * 0.33, rise * 1.25);
          const tongue = noise(u * 6 + curl, rise * 1.9 + phase * 0.15);
          const edge = Math.abs(u - 0.5 + drift + curl * 0.27);
          const light = Math.max(0, Math.min(1, (0.56 - edge + curl * 0.52 + tongue * 0.32) * 1.65));
          const p = 4 * (y * w + x);
          frame.data[p] = 106 + 145 * light;
          frame.data[p + 1] = 95 + 158 * light * light;
          frame.data[p + 2] = 255;
          frame.data[p + 3] = 255 * light;
        }
      }
      context.putImageData(frame, 0, 0);
    }
    function restart() {
      cancelAnimationFrame(id);
      last = 0;
      draw(performance.now());
    }
    motion.addEventListener("change", restart);
    restart();
    return () => {
      cancelAnimationFrame(id);
      motion.removeEventListener("change", restart);
    };
  }, []);
  return h("canvas", { ref, width: 32, height: 240, "aria-hidden": true });
}

function effortChoices(label, items, value, select) {
  const index = items.findIndex((item) => item.value === value);
  const step = (i) => `translateY(calc(${i} * var(--orchestrator-step)))`;
  const offset = step(index);
  const heat = (i) => 1 - i / Math.max(1, items.length - 1);
  // Buttons are the keyboard controls. The rail adds direct pointer scrubbing.
  function scrub(event) {
    const rail = event.currentTarget;
    if (!rail.hasPointerCapture(event.pointerId)) return;
    const rect = rail.getBoundingClientRect();
    const size = rect.height / items.length;
    const position = Math.max(
      0,
      Math.min(items.length - 1, (event.clientY - rect.top - rail.grabOffset) / size - 0.5)
    );
    rail.style.setProperty("--drag", position * size + "px");
    rail.style.setProperty("--drag-heat", heat(position));
    rail.preview = Math.round(position);
    for (const [i, button] of rail.parentElement.querySelectorAll("button").entries()) {
      button.toggleAttribute("data-preview", i === rail.preview);
    }
  }
  function finish(event) {
    const rail = event.currentTarget;
    if (!rail.hasPointerCapture(event.pointerId)) return;
    if (event.type === "pointerup") scrub(event);
    rail.releasePointerCapture(event.pointerId);
    rail.style.removeProperty("--drag");
    rail.style.removeProperty("--drag-heat");
    for (const button of rail.parentElement.querySelectorAll("button")) button.removeAttribute("data-preview");
    if (event.type === "pointerup" && rail.preview !== index) select(items[rail.preview].value);
  }
  return h(
    "div",
    {
      className: "t3-orchestrator-reasoning-choices",
      role: "group",
      "aria-label": label,
      onKeyDown: (event) => {
        const buttons = [...event.currentTarget.querySelectorAll("button")];
        const at = buttons.indexOf(event.target);
        const next = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: items.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        if (items[next]) {
          buttons[next].focus();
          select(items[next].value);
        }
      },
    },
    h(
      "div",
      {
        className: "t3-orchestrator-track",
        style: { "--heat": heat(index) },
        "aria-hidden": true,
        onPointerDown: (event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          const rail = event.currentTarget;
          const thumb = rail.querySelector("em")?.getBoundingClientRect();
          rail.grabOffset =
            thumb && event.clientY >= thumb.top && event.clientY <= thumb.bottom
              ? event.clientY - thumb.top - thumb.height / 2
              : 0;
          rail.setPointerCapture(event.pointerId);
          scrub(event);
        },
        onPointerMove: scrub,
        onPointerUp: finish,
        onPointerCancel: finish,
      },
      index >= 0 && h("div", { className: "t3o-fill" }, h("i", { style: { transform: offset } }, h(EffortFire))),
      items.map((item, i) => h("b", { key: item.value, style: { transform: step(i) } })),
      index >= 0 && h("em", { style: { transform: offset } })
    ),
    items.map((item) =>
      h(
        "button",
        {
          type: "button",
          key: item.value,
          "aria-pressed": item.value === value,
          onClick: () => select(item.value),
        },
        item.label
      )
    )
  );
}

function switchModel(target, model) {
  const next = defaultTarget(target.instanceId, model);
  for (const option of modelOptions(model)) {
    const value = target.options[option.id];
    if (option.choices.some((c) => c.value === value)) next.options[option.id] = value;
  }
  return next;
}

function TargetPicker({ target, providers, change, close }) {
  const [filter, setFilter] = React.useState("");
  const [pending, setPending] = React.useState(null);
  const timer = React.useRef(null);
  const provider = providers.find((p) => providerId(p) === target.instanceId);
  const models = supportedModels(provider).filter((m) =>
    (modelLabel(m) + " " + modelId(m)).toLowerCase().includes(filter.trim().toLowerCase())
  );
  function cancel() {
    clearTimeout(timer.current);
    setPending(null);
  }
  function choose(event, model) {
    cancel();
    const panel = event.currentTarget.closest("[popover]");
    const commit = () => {
      if (!panel?.matches(":popover-open")) return;
      if (modelId(model) !== target.model) change(switchModel(target, model));
      close();
    };
    if (!event.detail || matchMedia("(prefers-reduced-motion: reduce)").matches) return commit();
    setPending(modelId(model));
    timer.current = setTimeout(commit, 160);
  }
  return h(
    "div",
    {
      className: "t3o-model-list",
      onKeyDown: (event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
          return;
        }
        const search = event.currentTarget.querySelector("input");
        const results = [...event.currentTarget.querySelectorAll(".t3-orchestrator-picker-results button")];
        const at = results.indexOf(event.target);
        if (event.target !== search && at < 0) return;
        if (event.key === "Enter" && event.target === search) {
          event.preventDefault();
          results[0]?.click();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          (event.key === "ArrowDown" ? results[at + 1] : results[at - 1] ?? search)?.focus();
        }
      },
    },
    h("input", {
      type: "search",
      placeholder: "Search models…",
      "aria-label": "Search models",
      value: filter,
      onChange: (e) => {
        cancel();
        setFilter(e.target.value);
      },
    }),
    h(
      "div",
      { className: "t3-orchestrator-picker-results" },
      models.length
        ? models.map((model) =>
            h(
              "button",
              {
                type: "button",
                key: modelId(model),
                "aria-pressed": (pending ?? target.model) === modelId(model),
                onClick: (e) => choose(e, model),
              },
              h("span", null, modelLabel(model)),
              glyph("check")
            )
          )
        : h("p", { role: "status" }, "No matching models.")
    )
  );
}

function actionButton(label, icon, onClick, disabled) {
  return h(
    "button",
    { type: "button", className: "t3o-action", title: label, "aria-label": label, onClick, disabled },
    glyph(icon)
  );
}

function PresetTable({ lanes, catalog, edit, editing }) {
  const providers = catalog.filter((p) => supportedModels(p).length);
  const initial = (p) => defaultTarget(providerId(p), supportedModels(p)[0]);
  return h(
    "div",
    { className: "t3-orchestrator-table-scroll" },
    h(
      "table",
      { className: "t3-orchestrator-table" },
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          ["Role group", "Provider", "Model", "Effort", "Variants", ...(editing ? ["Order"] : [])].map((name) =>
            h("th", { key: name }, name)
          )
        )
      ),
      Object.entries(laneLabels).map(([lane, name]) => {
        const targets = lanes[lane] ?? [];
        const add = (after = -1) => {
          const choices = providers.flatMap((p) => supportedModels(p).map((m) => defaultTarget(providerId(p), m)));
          const next = [...targets];
          const unused = choices.find((c) => !targets.some((t) => modelKey(c) === modelKey(t)));
          next.splice(after + 1, 0, unused ?? initial(providers[0]));
          edit(lane, next);
        };
        return h(
          "tbody",
          { key: lane },
          targets.length
            ? targets.map((target, index) => {
                const provider = providers.find((p) => providerId(p) === target.instanceId);
                const model = supportedModels(provider).find((m) => modelId(m) === target.model);
                const options = modelOptions(model);
                const shown = model
                  ? { ...defaultTarget(target.instanceId, model).options, ...target.options }
                  : target.options;
                const label = name + ", target " + (index + 1);
                const change = (next) =>
                  edit(
                    lane,
                    targets.map((t, i) => (i === index ? next : t))
                  );
                const move = (delta) => {
                  const next = [...targets];
                  next.splice(index + delta, 0, ...next.splice(index, 1));
                  edit(lane, next);
                };
                const picker = (title, current, props) =>
                  h(Dropdown, {
                    key: title,
                    label: "Choose " + title + " for " + label,
                    current,
                    disabled: !edit || !providers.length,
                    ...props,
                  });
                const fields = (reasoning) => {
                  const controls = options
                    .filter((o) => isEffort(o) === reasoning)
                    .map((o) => {
                      const value = shown[o.id];
                      const text = o.choices.find((c) => c.value === value)?.label ?? choiceLabel(value);
                      const title = reasoning ? "Effort" : o.label ?? optionLabels[o.id] ?? o.id;
                      const select = (v) => change({ ...target, options: { ...shown, [o.id]: v } });
                      const items = o.choices.map((c) => ({
                        id: c.value,
                        label: c.label,
                        checked: c.value === value,
                        icon: speedIcon(c.label),
                      }));
                      if (!reasoning) return picker(title, text, { items, select, icon: speedIcon(text) });
                      const ranked = [...o.choices].sort(
                        (a, b) => effortOrder.indexOf(b.value) - effortOrder.indexOf(a.value)
                      );
                      return picker(title, text, {
                        kind: "effort",
                        content: () => effortChoices(title, ranked, value, select),
                      });
                    });
                  return controls.length ? controls : "—";
                };
                return h(
                  "tr",
                  { key: index, className: index ? "t3o-fallback" : undefined },
                  h("th", { scope: "row" }, index ? fallbackLabel(target, catalog) : name),
                  h(
                    "td",
                    null,
                    picker("provider", provider ? providerLabel(provider) : target.instanceId, {
                      items: providers.map((p) => ({
                        id: providerId(p),
                        label: providerLabel(p),
                        checked: p === provider,
                      })),
                      select: (id) => {
                        if (id !== target.instanceId) change(initial(providers.find((p) => providerId(p) === id)));
                      },
                    })
                  ),
                  h(
                    "td",
                    null,
                    picker("model", model ? modelLabel(model) : target.model, {
                      kind: "model",
                      disabled: !edit || !provider,
                      content: (close, pointerMotion) =>
                        h(TargetPicker, { target, providers, change, close, pointerMotion }),
                    })
                  ),
                  h("td", null, fields(true)),
                  h("td", null, fields(false)),
                  editing &&
                    h(
                      "td",
                      { className: "t3-orchestrator-row-actions" },
                      actionButton(
                        "Add fallback after " + label,
                        "plus",
                        () => add(index),
                        !providers.length || !edit
                      ),
                      actionButton("Move up", "up", () => move(-1), !index || !edit),
                      actionButton("Move down", "down", () => move(1), index === targets.length - 1 || !edit),
                      actionButton(
                        "Remove target",
                        "close",
                        () =>
                          edit(
                            lane,
                            targets.filter((_, i) => i !== index)
                          ),
                        !edit
                      )
                    )
                );
              })
            : h(
                "tr",
                null,
                h("th", null, name),
                h(
                  "td",
                  { colSpan: editing ? 5 : 4 },
                  h(
                    "button",
                    { type: "button", disabled: !edit || !providers.length, onClick: () => add() },
                    glyph("plus"),
                    "Add target"
                  )
                )
              )
        );
      })
    )
  );
}

function fallbackLabel(target, catalog) {
  const provider = catalog.find((p) => providerId(p) === target.instanceId);
  const name = /(?:^|[/.-])deepseek(?:[/.-]|$)/i.test(target.model)
    ? "DeepSeek"
    : (provider?.name ?? provider?.displayName) ||
      { codex: "Codex", claudeAgent: "Claude", opencode: "OpenCode" }[target.instanceId] ||
      target.instanceId;
  return name + " Fallback";
}

function EffortDisplaySettings({ ui }) {
  const display = host.storage.use(effortDisplayKey, {});
  const [error, setError] = React.useState("");
  return h(
    "div",
    { className: "t3o-effort-preferences" },
    [
      ["session", "Show effort in session details"],
      ["subagent", "Show effort in subagent details"],
    ].map(([key, label]) => {
      const checked = display[key] !== false;
      const change = async (value) => {
        try {
          await host.storage.set(effortDisplayKey, { ...host.storage.get(effortDisplayKey, {}), [key]: value });
          setError("");
        } catch (error) {
          setError(error.message);
        }
      };
      return ui?.Switch
        ? h(
            "div",
            { key, className: "t3o-effort-switch" },
            h("span", null, label),
            h(ui.Switch, { checked, onCheckedChange: change, "aria-label": label })
          )
        : h(
            "button",
            {
              key,
              type: "button",
              role: "switch",
              "aria-checked": checked,
              className: "t3o-effort-switch",
              onClick: () => change(!checked),
            },
            h("span", null, label),
            h("span", { className: "t3o-switch-track", "aria-hidden": true })
          );
    }),
    error && h("p", { role: "status" }, error)
  );
}

function delegationScope(chat) {
  const environmentId = chat?.environmentId;
  const prefix = environmentId + ":";
  if (!environmentId || !chat.threadKey?.startsWith(prefix) || chat.threadKey.length === prefix.length) {
    throw new Error("Open a thread to check delegation routing.");
  }
  return { environmentId, threadId: chat.threadKey.slice(prefix.length) };
}

function delegationPolicy(id, configs) {
  if (id === "default") return null;
  const preset = configs[id];
  if (!preset) throw new Error("Choose a valid preset.");
  return {
    label: preset.label,
    roles: Object.fromEntries(
      Object.entries(roles).map(([id, [lane]]) => [
        roleLabel(id),
        (preset.lanes[lane] ?? []).map(({ instanceId, model, options }) => ({
          providerInstanceId: instanceId,
          model,
          options,
        })),
      ])
    ),
  };
}

function HookInstallProgress({ state }) {
  const steps = [
    ["prepare", "Stage and verify archive"],
    ["launch", "Open installer window"],
    ["close", "Close T3EX"],
    ["replace", "Replace archive and save backup"],
    ["verify", "Restart and verify preset"],
  ];
  if (!state.step) return null;
  const done = state.step === "complete";
  const index = done ? steps.length : steps.findIndex(([key]) => key === state.step);
  if (index < 0) return null;
  return h(
    "section",
    { className: "t3o-install-progress", "aria-label": "Hook installation progress" },
    h("progress", { max: steps.length, value: index, "aria-label": "Completed installation steps" }),
    h(
      "ol",
      null,
      steps.map(([key, label], i) => {
        const phase = i < index ? "Complete" : i > index ? "Pending" : state.kind === "error" ? "Failed" : "Running";
        return h(
          "li",
          { key, "data-phase": phase, "aria-current": i === index ? "step" : undefined },
          h("span", null, label),
          h("span", null, phase)
        );
      })
    )
  );
}

function DelegationSettings() {
  const [state, setState] = React.useState({ kind: "checking", message: "Checking backend…" });
  const [confirmation, setConfirmation] = React.useState(null);
  const chat = host.chat.last();
  const threadKey = chat?.threadKey;
  const saved = host.storage.use("thread:" + (threadKey ?? ""), {});
  const configs = host.storage.use(presetStorageKey, presets);

  function request() {
    return {
      scope: delegationScope(chat),
      policy: delegationPolicy(Object.hasOwn(configs, saved.preset) ? saved.preset : "default", configs),
    };
  }

  async function inspect({ scope, policy }) {
    const status = await host.server.call("delegation.status", scope);
    if (status.remote)
      return { kind: "pending", message: "Open a local thread to configure this T3EX installation." };
    const patch = await host.server.call("delegation.patchStatus", scope);
    if (patch.state === "scheduled") return { kind: "installing", step: patch.step, message: patch.message };
    if (patch.state === "error")
      return {
        kind: "error",
        message: patch.message,
        step: patch.step,
        action: patch.canInstall ? "install" : patch.canSync ? "sync" : undefined,
      };
    if (status.version === 1) {
      const verified = await host.server.call("delegation.status", scope);
      return JSON.stringify(verified.policy) === JSON.stringify(policy)
        ? {
            kind: "ready",
            step: patch.step,
            canRestore: patch.canRestore,
            message: policy ? policy.label + " is enforced for T3 delegated tasks." : "Default routing is active.",
          }
        : { kind: "pending", message: "Backend preset needs syncing.", action: "sync", canRestore: patch.canRestore };
    }
    return {
      kind: patch.step === "complete" ? "ready" : "pending",
      step: patch.step,
      message: patch.message,
      action: patch.canInstall ? "install" : undefined,
    };
  }

  const launchPending = React.useRef(false);
  const installing = state.kind === "installing";
  React.useLayoutEffect(() => {
    let alive = true;
    setState({ kind: "checking", message: "Checking backend…" });
    Promise.resolve()
      .then(() => inspect(request()))
      .then(
        (next) => {
          if (alive) setState(next);
        },
        (error) => {
          if (alive) setState({ kind: "pending", message: error.message });
        }
      );
    return () => {
      alive = false;
    };
  }, [threadKey, saved.preset, configs]);

  React.useEffect(() => {
    if (!installing) return;
    let alive = true;
    let timer;
    async function check() {
      try {
        const next = await inspect(request());
        if (!alive) return;
        if (launchPending.current && next.kind !== "installing") {
          timer = setTimeout(check, 300);
          return;
        }
        setState(next);
        if (next.kind === "installing") timer = setTimeout(check, 1000);
      } catch (error) {
        if (!alive) return;
        if (launchPending.current) timer = setTimeout(check, 300);
        else setState((previous) => ({ kind: "error", step: previous.step, message: error.message }));
      }
    }
    timer = setTimeout(check, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [threadKey, saved.preset, configs, installing]);

  async function preview(operation) {
    setConfirmation({ loading: true });
    try {
      const { scope } = request();
      const details = await host.server.call("delegation.previewHook", { scope, operation });
      setConfirmation({ ...details, operation, threadKey });
    } catch (error) {
      setConfirmation({ error: error.message });
    }
  }

  async function fix(approved) {
    const action = approved?.operation ?? state.action;
    const archiveChange = action === "install" || action === "restore";
    if (archiveChange && !approved) return preview(action);
    if (archiveChange && approved.threadKey !== threadKey) {
      setConfirmation({ error: "The thread changed. Confirm the operation again." });
      return;
    }
    setConfirmation(null);
    if (!action) return;
    launchPending.current = archiveChange;
    setState(
      archiveChange
        ? { kind: "installing", step: "prepare", message: "Preparing verified patch…" }
        : { kind: "checking", message: "Applying preset…" }
    );
    try {
      const { scope, policy } = request();
      if (archiveChange) {
        const next = await host.server.call("delegation.installHook", { scope, policy, token: approved.token });
        setState({
          kind: next.state === "error" ? "error" : "installing",
          step: next.step ?? "launch",
          message: next.message,
          action: next.state === "error" && action === "install" ? "install" : undefined,
          canRestore: next.state === "error" && action === "restore",
        });
      } else {
        await host.server.call("delegation.apply", { ...scope, policy });
        const next = await inspect({ scope, policy });
        setState(
          next.kind === "ready"
            ? next
            : { ...next, kind: "error", message: "Preset verification failed. " + next.message }
        );
      }
    } catch (error) {
      setState((current) => ({
        kind: "error",
        step: current.step,
        message: error.message,
        action: action === "restore" ? undefined : action,
        canRestore: action === "restore",
      }));
    } finally {
      launchPending.current = false;
    }
  }

  return h(
    "div",
    { className: "t3o-effort-preferences t3o-delegation-settings" },
    h("strong", null, "Subagent preset enforcement"),
    h(HookInstallProgress, { state }),
    h("p", null, "Applies to T3 delegated tasks. Provider-native subagents use their provider’s configuration."),
    h(
      "div",
      { className: "t3o-setup-actions" },
      h(
        "span",
        { className: "t3o-setup-status", "data-state": state.kind, role: "status" },
        h("span", { className: "t3o-setup-dot", "aria-hidden": true }),
        state.message
      ),
      h(
        "button",
        { type: "button", disabled: !state.action || Boolean(confirmation), onClick: () => fix() },
        state.action === "install" ? "Install hook and restart" : "Fix routing"
      ),
      state.canRestore &&
        h(
          "button",
          { type: "button", disabled: Boolean(confirmation), onClick: () => preview("restore") },
          "Restore stock archive"
        )
    ),
    confirmation &&
      h(
        "section",
        { className: "t3o-install-progress", "aria-label": "Confirm T3EX archive operation" },
        h(
          "strong",
          null,
          confirmation.operation === "restore" ? "Restore the pre-hook archive" : "Install the delegation hook"
        ),
        confirmation.loading
          ? h("p", { role: "status" }, "Checking archive and backup paths…")
          : confirmation.error
          ? h("p", { role: "alert" }, confirmation.error)
          : h(
              React.Fragment,
              null,
              h(
                "p",
                null,
                "The external installer will prepare the archive, close T3EX, save a backup and restart the app."
              ),
              h(
                "dl",
                { className: "t3o-confirm-paths" },
                h("dt", null, "Archive to replace"),
                h("dd", null, confirmation.archive),
                confirmation.restoreSource && h("dt", null, "Restore from"),
                confirmation.restoreSource && h("dd", null, confirmation.restoreSource),
                h("dt", null, "Backup to create"),
                h("dd", null, confirmation.backup),
                confirmation.metadataBackup && h("dt", null, "Metadata backup"),
                confirmation.metadataBackup && h("dd", null, confirmation.metadataBackup)
              )
            ),
        h(
          "div",
          { className: "t3o-setup-actions" },
          h("button", { type: "button", onClick: () => setConfirmation(null) }, "Cancel"),
          h(
            "button",
            { type: "button", disabled: !confirmation.token, onClick: () => fix(confirmation) },
            "Confirm and restart"
          )
        )
      )
  );
}

function PresetSettings({ ui } = {}) {
  const all = host.storage.use(presetStorageKey, presets);
  const { environments, environmentId, catalog, setEnvironment } = usePresetCatalog();
  const [draft, setDraft] = React.useState(null);
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  function edit(id, entry) {
    const base = entry ?? Object.values(all)[0] ?? presets["claude-only"];
    setDraft({ id, before: base, label: id ? base.label : "", lanes: structuredClone(base.lanes) });
    setNotice("");
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const latest = host.storage.get(presetStorageKey, presets);
      const id = draft.id || crypto.randomUUID();
      if (draft.id && latest[id] !== draft.before)
        throw new Error("This preset changed. Reopen its editor and try again.");
      const next = validatePreset(draft.label, draft.lanes, latest, id, catalog);
      await host.storage.set(presetStorageKey, { ...latest, [id]: next });
      setDraft(null);
      setNotice(`Saved ${next.label}.`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id, entry) {
    setBusy(true);
    setNotice("");
    try {
      if (
        !(await host.confirm(`Remove “${entry.label}”?\nThreads using this preset will need a new selection.`, {
          variant: "destructive",
        }))
      )
        return;
      const latest = host.storage.get(presetStorageKey, presets);
      if (latest[id] !== entry) throw new Error("This preset changed. Reopen it before removing.");
      const remaining = { ...latest };
      delete remaining[id];
      await host.storage.set(presetStorageKey, remaining);
      setNotice(`Removed ${entry.label}.`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  const active = environments.find((item) => item.id === environmentId);
  function disclosure(id, entry) {
    const editing = draft?.id === id;
    const lanes = editing ? draft.lanes : entry.lanes;
    const update = (lane, targets) => {
      setNotice("");
      setDraft({
        id,
        before: editing ? draft.before : entry,
        label: editing ? draft.label : entry.label,
        lanes: { ...lanes, [lane]: targets },
      });
    };
    return h(
      "details",
      { className: "t3-orchestrator-disclosure", key: id, open: true },
      h(
        "summary",
        {
          onClick: (e) => {
            e.currentTarget.parentElement.dataset.pointerMotion = String(e.detail > 0);
          },
        },
        glyph(id || "layers"),
        h("span", null, entry.label),
        !editing &&
          actionButton(
            "Edit preset",
            "edit",
            (e) => {
              e.preventDefault();
              if (e.currentTarget) e.currentTarget.closest("details").open = true;
              edit(id, entry);
            },
            busy || Boolean(draft)
          ),
        !editing &&
          actionButton(
            "Remove preset",
            "remove",
            (e) => {
              e.preventDefault();
              remove(id, entry);
            },
            busy || Boolean(draft)
          ),
        h("span", { className: "t3-orchestrator-disclosure-chevron", "aria-hidden": true })
      ),
      h(
        "form",
        { className: "t3-orchestrator-disclosure-content", onSubmit: editing ? save : (e) => e.preventDefault() },
        editing &&
          h(
            "label",
            null,
            "Preset name",
            h("input", {
              value: draft.label,
              required: true,
              maxLength: 60,
              disabled: busy,
              autoFocus: !id,
              onChange: (e) => setDraft({ ...draft, label: e.target.value }),
            })
          ),
        h(PresetTable, { lanes, catalog, editing, edit: busy || (draft && !editing) ? null : update }),
        editing &&
          h(
            "div",
            { className: "t3-orchestrator-settings-actions" },
            h(
              "button",
              {
                type: "button",
                disabled: busy,
                onClick: () => {
                  setDraft(null);
                  setNotice("");
                },
              },
              "Cancel"
            ),
            h(
              "button",
              { type: "submit", disabled: busy || !catalog.length, className: "t3-orchestrator-primary" },
              glyph("check"),
              "Save preset"
            )
          ),
        editing && notice && h("p", { role: "status" }, notice)
      )
    );
  }
  return h(
    "section",
    { className: "t3-orchestrator-settings", "aria-label": "Manage orchestration presets" },
    h(DelegationSettings),
    h(EffortDisplaySettings, { ui }),
    h(
      "div",
      { className: "t3-orchestrator-settings-actions t3-orchestrator-settings-toolbar" },
      h(Dropdown, {
        kind: "environment",
        label: "Provider environment",
        current: active.label,
        icon: active.icon,
        disabled: busy,
        items: environments.map((item) => ({ ...item, checked: item === active })),
        select: setEnvironment,
      }),
      h(
        "button",
        { type: "button", disabled: busy || Boolean(draft), onClick: () => edit("") },
        glyph("plus"),
        "Add preset"
      )
    ),
    !catalog.length && h("p", { role: "status" }, "No supported models in this environment."),
    !draft && notice && h("p", { role: "status" }, notice),
    draft?.id === "" && disclosure("", { label: "New preset" }),
    Object.entries(all).map(([id, entry]) => disclosure(id, entry))
  );
}
