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
const effortOptionIds = new Set(["effort", "reasoningEffort", "thinking", "variant"]);

const optionLabels = {
  effort: "Effort",
  reasoningEffort: "Effort",
  variant: "Variant",
  serviceTier: "Speed",
  fastMode: "Fast mode",
  fast: "Fast mode",
  speed: "Speed",
};
const effortOrder = ["off", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "ultrathink", "persistent"];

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
    option.id === "thinking" ||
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
  if (name.toLowerCase() === "default") throw new Error("Default is reserved for native selection.");
  if (!name || name.length > 60) throw new Error("Enter a preset name between 1 and 60 characters.");
  if (
    Object.entries(current).some(([key, value]) => key !== id && value.label.toLowerCase() === name.toLowerCase())
  ) {
    throw new Error("A preset with that name already exists.");
  }
  for (const [lane, targets] of Object.entries(lanes)) {
    const invalid = (message, index = 0, field = "model") =>
      Object.assign(new Error(laneLabels[lane] + " " + message), { lane, index, field });
    if (targets.length > maxLaneTargets) throw invalid("allows at most 32 targets.");
    for (const [index, target] of targets.entries()) {
      const provider = catalog.find(p => providerId(p) === target.instanceId);
      const models = supportedModels(provider);
      const model = models.find(entry => modelId(entry) === target.model);
      const recoveryField = models.length ? "model" : "provider";
      const selected = Object.entries(target.options).filter(([key]) => effortOptionIds.has(key));
      if (
        (selected.length === 0 && modelOptions(model).some(({ id }) => effortOptionIds.has(id))) ||
        selected.some(([, value]) => !value || value === "auto" || value === "t3:default")
      ) {
        throw invalid("needs an explicit effort or variant.", index,
          modelOptions(model).some(isEffort) ? "Effort" : recoveryField);
      }
      if (
        !matchesTarget(target, catalog, false) &&
        !current[id]?.lanes[lane]?.some((old) => JSON.stringify(old) === JSON.stringify(target))
      ) {
        throw invalid("has an unavailable model or option. Replace or remove that target.", index, recoveryField);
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

function providerLabel(provider) {
  return provider.name ?? provider.displayName ?? providerId(provider);
}

function supportedModels(provider) {
  return (provider?.models ?? []).filter((model) => model.supportsTextGeneration !== false);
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
      if (canvas.ownerDocument.hidden) return;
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
    canvas.ownerDocument.addEventListener("visibilitychange", restart);
    restart();
    return () => {
      cancelAnimationFrame(id);
      motion.removeEventListener("change", restart);
      canvas.ownerDocument.removeEventListener("visibilitychange", restart);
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
    const size = rail.dragRect.height / items.length;
    const position = Math.max(
      0,
      Math.min(items.length - 1, (event.clientY - rail.dragRect.top - rail.grabOffset) / size - 0.5)
    );
    rail.style.setProperty("--drag", position * size + "px");
    rail.style.setProperty("--drag-heat", heat(position));
    const preview = Math.round(position);
    if (preview === rail.preview) return;
    rail.dragButtons[rail.preview]?.removeAttribute("data-preview");
    rail.dragButtons[preview].setAttribute("data-preview", "");
    rail.preview = preview;
  }
  function finish(event) {
    const rail = event.currentTarget;
    const captured = rail.hasPointerCapture(event.pointerId);
    const commit = event.type === "pointerup" && captured;
    if (commit) scrub(event);
    if (captured) rail.releasePointerCapture(event.pointerId);
    rail.style.removeProperty("--drag");
    rail.style.removeProperty("--drag-heat");
    rail.dragButtons?.[rail.preview]?.removeAttribute("data-preview");
    rail.dragButtons = null;
    rail.dragRect = null;
    const preview = rail.preview;
    rail.preview = null;
    if (commit && preview !== index && items[preview]) select(items[preview].value);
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
          rail.dragRect = rail.getBoundingClientRect();
          rail.dragButtons = rail.parentElement.querySelectorAll("button");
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
        onLostPointerCapture: finish,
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
  React.useEffect(() => () => clearTimeout(timer.current), []);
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
        : h("p", { role: "status" }, "No matching models. Try a different search.")
    )
  );
}

function actionButton(label, icon, onClick, disabled, context) {
  return h(
    "button",
    { type: "button", className: "t3o-action", title: label,
      "aria-label": context ? label + " · " + context : label, onClick, disabled },
    glyph(icon)
  );
}

function PresetTable({ lanes, catalog, edit, editing, fieldError }) {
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
          if (targets.length >= maxLaneTargets) return;
          const choices = providers.flatMap((p) => supportedModels(p).map((m) => defaultTarget(providerId(p), m)));
          const next = [...targets];
          const unused = choices.find((c) => !targets.some((t) => modelKey(c) === modelKey(t)));
          next.splice(after + 1, 0, unused ?? initial(providers[0]));
          edit(lane, next);
        };
        return h(
          "tbody",
          { key: lane, "data-lane": lane },
          targets.length
            ? targets.flatMap((target, index) => {
                const provider = providers.find((p) => providerId(p) === target.instanceId);
                const model = supportedModels(provider).find((m) => modelId(m) === target.model);
                const options = modelOptions(model);
                const shown = model
                  ? { ...defaultTarget(target.instanceId, model).options, ...target.options }
                  : target.options;
                const label = name + ", target " + (index + 1);
                const invalid = fieldError?.lane === lane && fieldError.index === index ? fieldError : null;
                const errorId = invalid && "t3o-error-" + lane + "-" + index;
                const change = (next) =>
                  edit(
                    lane,
                    targets.map((t, i) => (i === index ? next : t))
                  );
                const move = (event, delta) => {
                  const group = event.currentTarget.closest("tbody");
                  const next = [...targets];
                  next.splice(index + delta, 0, ...next.splice(index, 1));
                  edit(lane, next);
                  requestAnimationFrame(() => {
                    const row = group.querySelector(`[data-target-index="${index + delta}"]`);
                    const direction = delta < 0 ? "Move up" : "Move down";
                    const action = row?.querySelector(`button[title="${direction}"]:enabled`) ??
                      row?.querySelector('button[title^="Move"]:enabled');
                    action?.focus();
                  });
                };
                const picker = (title, current, props) => {
                  if (!editing) return h("span", {key:title, className:"t3o-preview-value"}, current);
                  return h(Dropdown, {
                    key: title,
                    label: "Choose " + title + " for " + label,
                    current,
                    errorId: title === invalid?.field ? errorId : undefined,
                    disabled: !edit || !providers.length,
                    ...props,
                  });
                };
                const fields = (reasoning) => {
                  const controls = options
                    .filter((o) => isEffort(o) === reasoning)
                    .map((o) => {
                      const recorded = target.options[o.id];
                      const missingEffort = reasoning && (!recorded || recorded === "auto" || recorded === "t3:default");
                      const value = missingEffort ? undefined : shown[o.id];
                      const text = missingEffort ? (editing ? "Choose effort" : "Not set") :
                        o.choices.find((c) => c.value === value)?.label ?? choiceLabel(value);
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
                const row = h(
                  "tr",
                  { key: index, className: index ? "t3o-fallback" : undefined, "data-target-index": index },
                  h("th", { scope: "row" }, index ? fallbackLabel(target, catalog) : name),
                  h(
                    "td",
                    { "data-field": "Provider" },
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
                    { "data-field": "Model" },
                    picker("model", model ? modelLabel(model) : target.model, {
                      kind: "model",
                      disabled: !edit || !provider,
                      content: (close, pointerMotion) =>
                        h(TargetPicker, { target, providers, change, close, pointerMotion }),
                    })
                  ),
                  h("td", { "data-field": "Effort" }, fields(true)),
                  h("td", { "data-field": "Variants" }, fields(false)),
                  editing &&
                    h(
                      "td",
                      { className: "t3-orchestrator-row-actions", "data-field": "Order" },
                      actionButton(
                        "Add fallback after " + label,
                        "plus",
                        () => add(index),
                        !providers.length || !edit || targets.length >= maxLaneTargets
                      ),
                      actionButton("Move up", "up", (event) => move(event,-1), !index || !edit, label),
                      actionButton("Move down", "down", (event) => move(event,1), index === targets.length - 1 || !edit, label),
                      actionButton(
                        "Remove target",
                        "close",
                        () =>
                          edit(
                            lane,
                            targets.filter((_, i) => i !== index)
                          ),
                        !edit,
                        label
                      )
                    )
                );
                return invalid ? [row, h("tr", {key:"error-"+index},
                  h("td", {colSpan:6}, h("p", {id:errorId, className:"t3o-edit-error",role:"alert"}, invalid.message))
                )] : [row];
              })
            : h(
                "tr",
                null,
                h("th", null, name),
                h(
                  "td",
                  { colSpan: editing ? 5 : 4 },
                  editing ? h(
                    "button",
                    { type: "button", disabled: !edit || !providers.length, onClick: () => add() },
                    glyph("plus"),
                    "Add target"
                  ) : "No target configured"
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
      { codex: "Codex", claudeAgent: "Claude", opencode: "OpenCode", pi: "Pi", antigravity: "Antigravity" }[target.instanceId] ||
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

function HookInstallProgress({ state }) {
  const steps = [
    ["launch", "Open installer window"],
    ["confirm", "Confirm in the installer shell"],
    ["prepare", "Stage and verify archive"],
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
        const phase = i < index ? "Complete" : i > index ? "Pending" : state.kind === "error" ? "Failed" :
          key === "confirm" ? "Waiting for you" : "Running";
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
  const chat = host.chat.last();
  const threadKey = chat?.threadKey;
  const saved = host.storage.use("thread:" + (threadKey ?? ""), {});
  const configs = upgradePresetCatalog(host.storage.use(presetStorageKey, presets));

  function request() {
    return {
      scope: delegationScope(chat),
      policy: delegationPolicy(threadPreset(saved, configs).id, configs),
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
        canRestore: patch.canRestore,
      };
    if (patch.state === "installable" && patch.canInstall)
      return { kind: "pending", action: "install", message: patch.message };
    if (patch.state === "unsupported") return { kind: "error", message: patch.message };
    if (readyHook(status)) {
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

  async function fix(action = state.action) {
    const archiveChange = action === "install" || action === "restore";
    if (!action) return;
    launchPending.current = archiveChange;
    setState(
      archiveChange
        ? { kind: "installing", step: "launch", message: "Opening the installer window…" }
        : { kind: "checking", message: "Applying preset…" }
    );
    try {
      const { scope, policy } = request();
      if (archiveChange) {
        const next = await host.server.call("delegation.installHook", { scope, policy, operation: action });
        if (next.state === "cancelled") {
          setState(await inspect({ scope, policy }));
          return;
        }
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
    h("h3", null, "Subagent preset enforcement"),
    h("p", null, "Named presets route Pi and OpenCode subagents through T3 delegation. Default uses native routing."),
    h(
      "div",
      { className: "t3o-setup-actions" },
      h(
        "span",
        { className: "t3o-setup-status", "data-state": state.kind, role: "status" },
        h("span", { className: "t3o-setup-dot", "aria-hidden": true }),
        state.message
      ),
      (state.action || state.kind === "checking") && h(
        "button",
        { type: "button", disabled: !state.action, onClick: () => fix() },
        state.action === "install" ? "Install hook and restart" :
          state.kind === "checking" ? "Checking setup…" : "Sync preset"
      ),
      state.canRestore &&
        h("button", { type: "button", disabled: installing, onClick: () => fix("restore") }, "Restore stock archive")
    ),
    state.step === "complete"
      ? h("details", {className:"t3o-install-history"},
          h("summary", null, "Installation details"),
          h(HookInstallProgress, { state }))
      : h(HookInstallProgress, { state })
  );
}

function roleHookView({ state, needsApproval, message }) {
  const views = {
    missing: ["pending", "Not installed", [["install", "Install"]]],
    outdated: ["error", "Does not match this plugin version", [["install", "Repair"], ["uninstall", "Uninstall"]]],
    installed: needsApproval
      ? ["pending", "Installed. Approve it in Codex with /hooks", [["uninstall", "Uninstall"]]]
      : ["ready", "Installed", [["uninstall", "Uninstall"]]],
    invalid: ["error", message, []],
    custom: ["pending", "Custom home folder. Not managed here", []],
    unsupported: ["pending", "Role hook not supported", []],
  };
  const [kind, text, actions] = views[state];
  return { kind, text, actions };
}

function RoleHookSettings() {
  const { catalog } = usePresetCatalog();
  const providers = catalog.map((provider) => ({
    instanceId: providerId(provider),
    driver: provider.driver ?? providerId(provider),
    name: provider.displayName ?? providerId(provider),
  }));
  const key = providers.map((provider) => provider.instanceId + ":" + provider.driver).join();
  const [rows, setRows] = React.useState([]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const refresh = () => host.server.call("roleHooks.status", { providers }).then(
    (next) => setRows(next),
    (failure) => setError(failure.message)
  );
  React.useEffect(() => {
    void refresh();
    // A settings file can change outside T3, so check again on return.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [key]);

  async function apply(instanceId, action) {
    setBusy(true);
    setError("");
    try {
      await host.server.call("roleHooks.apply", { providers, instanceId, action });
    } catch (failure) {
      setError(failure.message);
    }
    await refresh();
    setBusy(false);
  }

  return h(
    "div",
    { className: "t3o-effort-preferences t3o-delegation-settings" },
    h("h3", null, "Orchestrator role hook"),
    h("p", null, "Tells Claude and Codex threads on this computer to act as Orchestrator when that role is selected."),
    rows.map((row) => {
      const view = roleHookView(row);
      const name = providers.find((provider) => provider.instanceId === row.instanceId)?.name ?? row.instanceId;
      return h(
        "div",
        { className: "t3o-setup-actions", key: row.instanceId },
        h("span", null, name),
        h(
          "span",
          { className: "t3o-setup-status", "data-state": view.kind },
          h("span", { className: "t3o-setup-dot", "aria-hidden": true }),
          view.text
        ),
        view.actions.map(([action, label]) =>
          h("button", { type: "button", key: action, disabled: busy, "aria-label": label + " role hook for " + name,
            onClick: () => apply(row.instanceId, action) }, label))
      );
    }),
    error && h("p", { role: "alert" }, error)
  );
}

function PresetSettings({ ui } = {}) {
  const all = upgradePresetCatalog(host.storage.use(presetStorageKey, presets));
  const { environments, environmentId, catalog, setEnvironment } = usePresetCatalog();
  const hasModels = catalog.some(provider => supportedModels(provider).length);
  const [draft, setDraft] = React.useState(null);
  const [notice, setNotice] = React.useState("");
  const [fieldError, setFieldError] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  function edit(id, entry) {
    const base = entry ?? Object.values(all)[0] ?? presets["claude-only"];
    setDraft({ id, before: base, label: id ? base.label : "", lanes: structuredClone(base.lanes) });
    setNotice("");
    setFieldError(null);
  }

  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    let storedDraft;
    setBusy(true);
    setNotice("");
    setFieldError(null);
    try {
      const latest = upgradePresetCatalog(host.storage.get(presetStorageKey, presets));
      const id = draft.id || crypto.randomUUID();
      if (draft.id && latest[id] !== draft.before)
        throw new Error("This preset changed. Reopen its editor and try again.");
      const next = validatePreset(draft.label, draft.lanes, latest, id, catalog);
      const updated = { ...latest, [id]: next };
      await host.storage.set(presetStorageKey, updated);
      storedDraft = { ...draft, id, before: next };
      await publishMobileCatalog(updated);
      setDraft(null);
      setNotice(`Saved ${next.label}.`);
    } catch (error) {
      if (storedDraft) setDraft(storedDraft);
      if (error.lane) setFieldError(error);
      else setNotice(error.message);
      if (form) requestAnimationFrame(() => {
        const row = error.lane && form.querySelector(`[data-lane="${error.lane}"] [data-target-index="${error.index}"]`);
        const focus = row ? (row.querySelector('[aria-invalid="true"]:enabled') ??
          row.querySelector('button:not([disabled])')) : form.querySelector('input, button');
        focus?.focus();
      });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id, entry) {
    setBusy(true);
    setNotice("");
    try {
      const keys = (await savedThreadKeys()).filter((key) => host.storage.get(key, {}).preset === id);
      if (
        !(await host.confirm(`Remove “${entry.label}”?\nAll threads using this preset will return to Default and clear their routing policy. Saved threads found: ${keys.length}.`, {
          variant: "destructive",
        }))
      )
        return;
      const latest = upgradePresetCatalog(host.storage.get(presetStorageKey, presets));
      if (latest[id] !== entry) throw new Error("This preset changed. Reopen it before removing.");
      await clearPresetThreads(id, keys);
      const fresh = upgradePresetCatalog(host.storage.get(presetStorageKey, presets));
      if (fresh[id] !== entry) throw new Error("This preset changed. Reopen it before removing.");
      const remaining = { ...fresh };
      delete remaining[id];
      await host.storage.set(presetStorageKey, remaining);
      await publishMobileCatalog(remaining);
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
      setFieldError(null);
      setDraft({
        id,
        before: editing ? draft.before : entry,
        label: editing ? draft.label : entry.label,
        lanes: { ...lanes, [lane]: targets },
      });
    };
    const headerActions = !editing && h(
      "div",
      { className: "t3o-preset-actions", role: "group", "aria-label": entry.label + " actions" },
      actionButton("Edit preset", "edit", (event) => {
        const disclosure = event.currentTarget?.closest(".t3o-preset-card")?.querySelector("details");
        if (disclosure) disclosure.open = true;
        edit(id, entry);
      }, busy || Boolean(draft)),
      actionButton("Remove preset", "remove", () => remove(id, entry), busy || Boolean(draft))
    );
    const details = h(
      "details",
      { className: "t3-orchestrator-disclosure", open: true },
      h(
        "summary",
        {
          onClick: (e) => {
            e.currentTarget.parentElement.dataset.pointerMotion = String(e.detail > 0);
          },
        },
        glyph(id || "layers"),
        h("span", null, entry.label),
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
              autoFocus: true,
              onChange: (e) => setDraft({ ...draft, label: e.target.value }),
            })
          ),
        editing && notice && h("p", { className:"t3o-edit-error", role: "alert" }, notice),
        h(PresetTable, { lanes, catalog, editing, fieldError:editing ? fieldError : null, edit: !editing || busy ? null : update }),
        editing &&
          h(
            "div",
            { className: "t3-orchestrator-settings-actions" },
            h(
              "button",
              {
                type: "button",
                disabled: busy,
                onClick: (event) => {
                  const heading = event.currentTarget?.closest("details")?.querySelector("summary");
                  setDraft(null);
                  setNotice("");
                  setFieldError(null);
                  heading?.focus();
                },
              },
              "Cancel"
            ),
            h(
              "button",
              { type: "submit", disabled: busy || !hasModels, className: "t3-orchestrator-primary" },
              glyph("check"),
              "Save preset"
            )
          )
      )
    );
    return h("div", { className: "t3o-preset-card", key: id }, details, headerActions);
  }
  return h(
    "section",
    { className: "t3-orchestrator-settings", "aria-label": "Manage orchestration presets" },
    h(DelegationSettings),
    h(RoleHookSettings),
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
    !hasModels && h("p", { role: "status" }, "No supported models. Choose another provider environment."),
    !draft && notice && h("p", { role: "status" }, notice),
    draft?.id === "" && disclosure("", { label: "New preset" }),
    Object.entries(all).map(([id, entry]) => disclosure(id, entry))
  );
}
