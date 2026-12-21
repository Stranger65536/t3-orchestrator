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
const reasoningOptionIds = new Set(["effort", "reasoningEffort"]);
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
const effortOrder = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra", "ultrathink", "persistent"];

function choiceLabel(value) {
  if (value === "priority") return "Fast";
  if (value === "default") return "Standard";
  if (value === "xhigh") return "Extra high";
  if (value === true) return "On";
  if (value === false) return "Off";
  return typeof value === "string" ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function optionChoices(model, descriptor) {
  return optionValues(model, descriptor.id)
    .filter((value) => value !== "auto" && value !== "t3:default" && value !== "")
    .map((value) => {
      const label = descriptor.options?.find(({ id }) => id === value)?.label;
      return { value, label: label && label !== value ? label : choiceLabel(value) };
    });
}

function modelOptions(model) {
  if (!model) return [];
  return (model.capabilities?.optionDescriptors ?? model.options ?? [])
    .filter((option) => !threadOptionIds.has(option.id))
    .map((option) => ({ ...option, choices: optionChoices(model, option) }))
    .filter((option) => option.choices.length > 0);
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
      if (!matchesTarget(target, catalog, false)) {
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

function choiceButtons(label, choices, value, onSelect, className) {
  return h(
    "div",
    { className, role: "group", "aria-label": label },
    choices.map((choice) =>
      h(
        "button",
        {
          type: "button",
          key: String(choice.value),
          "aria-pressed": choice.value === value,
          onClick: () => onSelect(choice.value),
        },
        glyph(speedIcon(choice.label)),
        choice.label
      )
    )
  );
}

function effortChoices(label, items, value, select) {
  const index = items.findIndex((item) => item.value === value);
  const step = (i) => `translateY(calc(${i} * var(--orchestrator-step)))`;
  const offset = step(index);
  // Buttons are the keyboard controls. The rail adds direct pointer scrubbing.
  function scrub(event) {
    const rail = event.currentTarget;
    if (!rail.hasPointerCapture(event.pointerId)) return;
    const rect = rail.getBoundingClientRect();
    const row = Math.floor(((event.clientY - rect.top) * items.length) / rect.height);
    const next = items[Math.max(0, Math.min(items.length - 1, row))];
    if (next.value !== value) select(next.value);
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
        "aria-hidden": true,
        onPointerDown: (event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          scrub(event);
        },
        onPointerMove: scrub,
      },
      index >= 0 && h("div", { className: "t3o-fill" }, h("i", { style: { transform: offset } })),
      items.map((item, i) => h("b", { key: item.value, style: { transform: step(i) } })),
      index >= 0 && h("em", { style: { transform: offset } }, flame(1 - index / Math.max(1, items.length - 1)))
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

function TargetPicker({ target, providers, change, close, pointerMotion }) {
  const [filter, setFilter] = React.useState("");
  const [providerFilter, setProviderFilter] = React.useState(target.instanceId);
  const models = providers
    .filter((provider) => !providerFilter || providerId(provider) === providerFilter)
    .flatMap((provider) => supportedModels(provider).map((model) => ({ provider, model })))
    .filter(({ provider, model }) =>
      `${modelLabel(model)} ${modelId(model)} ${providerLabel(provider)}`
        .toLowerCase()
        .includes(filter.trim().toLowerCase())
    );
  const currentProvider = providers.find((provider) => providerId(provider) === target.instanceId);
  const currentModel = supportedModels(currentProvider).find((model) => modelId(model) === target.model);
  const choices = modelOptions(currentModel);
  const shown = currentModel
    ? { ...defaultTarget(target.instanceId, currentModel).options, ...target.options }
    : target.options;
  const group = (option, className) => {
    const ranked =
      reasoningOptionIds.has(option.id) && option.choices.every(({ value }) => effortOrder.includes(value));
    const items = ranked
      ? [...option.choices].sort((a, b) => effortOrder.indexOf(b.value) - effortOrder.indexOf(a.value))
      : option.choices;
    const name = option.label ?? optionLabels[option.id] ?? option.id;
    return h(
      "div",
      { className: "t3-orchestrator-option-group", key: `${target.instanceId}:${target.model}:${option.id}` },
      h("span", null, name),
      (reasoningOptionIds.has(option.id) ? effortChoices : choiceButtons)(
        name,
        items,
        shown[option.id],
        (value) => change({ ...target, options: { ...shown, [option.id]: value } }),
        className
      )
    );
  };
  const reasoning = choices.filter((option) => reasoningOptionIds.has(option.id));
  const variants = choices.filter((option) => !reasoningOptionIds.has(option.id));
  return h(
    "div",
    {
      className: "t3-orchestrator-picker",
      "aria-label": "Choose model and variants",
      "data-pointer-motion": pointerMotion,
      onPointerDownCapture: (event) => {
        event.currentTarget.dataset.pointerMotion = "true";
      },
      onKeyDownCapture: (event) => {
        event.currentTarget.dataset.pointerMotion = "false";
      },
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
    h(
      "div",
      { className: "t3-orchestrator-picker-main" },
      choiceButtons(
        "Model providers",
        [
          { value: "", label: "All providers" },
          ...providers.map((provider) => ({
            value: providerId(provider),
            label: providerLabel(provider),
          })),
        ],
        providerFilter,
        setProviderFilter,
        "t3-orchestrator-picker-rail"
      ),
      h(
        "div",
        { className: "t3-orchestrator-picker-models" },
        h("input", {
          type: "search",
          placeholder: "Search models…",
          "aria-label": "Search models",
          autoFocus: true,
          value: filter,
          onChange: (event) => setFilter(event.target.value),
        }),
        h(
          "div",
          { className: "t3-orchestrator-picker-results" },
          models.length
            ? models.map(({ provider, model }) => {
                const selected = providerId(provider) === target.instanceId && modelId(model) === target.model;
                return h(
                  "button",
                  {
                    type: "button",
                    key: `${providerId(provider)}:${modelId(model)}`,
                    "aria-pressed": selected,
                    onClick: () => {
                      if (!selected) change(defaultTarget(providerId(provider), model));
                    },
                  },
                  h("span", null, modelLabel(model)),
                  h("small", null, providerLabel(provider)),
                  selected && h("span", { "aria-hidden": true }, "✓")
                );
              })
            : h("p", { role: "status" }, "No matching models.")
        )
      ),
      reasoning.length > 0 &&
        h(
          "div",
          { className: "t3-orchestrator-picker-reasoning" },
          h(
            "div",
            { className: "t3-orchestrator-picker-heading" },
            "Reasoning",
            h("small", null, modelLabel(currentModel))
          ),
          reasoning.map((option) => group(option, "t3-orchestrator-reasoning-choices"))
        )
    ),
    h(
      "div",
      { className: "t3-orchestrator-picker-footer" },
      variants.map((option) => group(option, "t3-orchestrator-segments")),
      h("button", { type: "button", onClick: close }, "Done")
    )
  );
}

function flame(heat) {
  return h(
    "svg",
    {
      className: "t3o-flame",
      viewBox: "0 0 24 28",
      preserveAspectRatio: "none",
      "aria-hidden": true,
      style: { height: 0.75 + heat * 0.85 + "rem", animationDuration: 500 - 300 * heat + "ms" },
    },
    h("path", { fill: "#8173df", d: "M12 27C-1 27 0 14 6 9Q5 14 10 14Q17 8 11 0Q22 5 19 14L22 10Q27 27 12 27" }),
    h("path", { fill: "#c3caff", d: "M12 26Q3 22 12 12Q13 18 16 16Q21 23 12 26" })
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
        const add = () => edit(lane, [...targets, initial(providers[0])]);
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
                    .filter((o) => reasoningOptionIds.has(o.id) === reasoning)
                    .map((o) => {
                      const value = shown[o.id];
                      const text = o.choices.find((c) => c.value === value)?.label ?? choiceLabel(value);
                      const title = o.label ?? optionLabels[o.id] ?? o.id;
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
                  return controls.length
                    ? controls
                    : Object.entries(target.options)
                        .filter(([k]) => reasoningOptionIds.has(k) === reasoning)
                        .map(([, v]) => choiceLabel(v))
                        .join(", ") || "—";
                };
                return h(
                  "tr",
                  { key: index },
                  h("th", { scope: "row" }, index ? "Fallback " + index : name),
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
                      !index && actionButton("Add fallback", "plus", add, !providers.length || !edit),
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
                    { type: "button", disabled: !edit || !providers.length, onClick: add },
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

function PresetSettings() {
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
