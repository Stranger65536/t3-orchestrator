const laneLabels = {
  router: "Orchestration", quick: "Quick", build: "Implementation", reasoning: "Planning and reasoning",
  review: "Review", lookup: "Repository lookup", docs: "Documentation", visual: "Visual review",
};
const effortOptionIds = new Set(["effort", "reasoningEffort", "variant"]);
const reasoningOptionIds = new Set(["effort", "reasoningEffort"]);
const threadOptionIds = new Set(["agent", "role", "cyberAccessProgram"]);
const optionLabels = { effort: "Effort", reasoningEffort: "Effort", variant: "Variant", serviceTier: "Speed", fastMode: "Fast mode", fast: "Fast mode", speed: "Speed" };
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
      option.default, option.defaultValue, option.options?.find(({ isDefault }) => isDefault)?.id,
      effortOptionIds.has(option.id) ? "medium" : "default",
    ];
    options[option.id] = candidates.find((value) => values.includes(value)) ?? values[0];
  }
  return { instanceId, model: model.id ?? model.slug, options };
}

function validatePreset(label, lanes, current, id, catalog) {
  const name = label.trim();
  if (!name || name.length > 60) throw new Error("Enter a preset name between 1 and 60 characters.");
  if (Object.entries(current).some(([key, value]) => key !== id && value.label.toLowerCase() === name.toLowerCase())) {
    throw new Error("A preset with that name already exists.");
  }
  for (const [lane, targets] of Object.entries(lanes)) {
    for (const target of targets) {
      const selected = Object.entries(target.options).filter(([key]) => effortOptionIds.has(key));
      if (selected.length === 0 || selected.some(([, value]) => !value || value === "auto" || value === "t3:default")) {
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

function catalogForEnvironment(map, environmentId) {
  return map?.get(environmentId) ?? (map?.size === 1 ? map.values().next().value : []) ?? [];
}

function usePresetCatalog() {
  const map = host.t3.useAtom(host.t3.atoms.environments.providersByEnvironmentAtom);
  const [environment, setEnvironment] = React.useState(() => host.chat.last()?.environmentId ?? "");
  const environmentId = map?.has(environment) ? environment : map?.keys().next().value;
  const catalog = catalogForEnvironment(map, environmentId);
  return { map, environmentId, catalog, setEnvironment };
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
  return h("div", { className, role: "group", "aria-label": label },
    choices.map((choice) => h("button", {
      type: "button", key: String(choice.value), "aria-pressed": choice.value === value,
      onClick: () => onSelect(choice.value),
    }, choice.label)));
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
    const row = Math.floor((event.clientY - rect.top) * items.length / rect.height);
    const next = items[Math.max(0, Math.min(items.length - 1, row))];
    if (next.value !== value) select(next.value);
  }
  return h("div", { className: "t3-orchestrator-reasoning-choices", role: "group", "aria-label": label,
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
    } },
    h("div", { className: "t3-orchestrator-track", "aria-hidden": true,
      onPointerDown: (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        scrub(event);
      }, onPointerMove: scrub },
      index >= 0 && h("i", { style: { transform: offset } }),
      items.map((item, i) => h("b", { key: item.value, style: { transform: step(i) } })),
      index >= 0 && h("em", { style: { transform: offset } })),
    items.map((item) => h("button", { type: "button", key: item.value, "aria-pressed": item.value === value,
      onClick: () => select(item.value) }, item.label)));
}

function TargetPicker({ target, providers, change, close, pointerMotion }) {
  const [filter, setFilter] = React.useState("");
  const [providerFilter, setProviderFilter] = React.useState(target.instanceId);
  const models = providers
    .filter((provider) => !providerFilter || providerId(provider) === providerFilter)
    .flatMap((provider) => supportedModels(provider).map((model) => ({ provider, model })))
    .filter(({ provider, model }) => `${modelLabel(model)} ${modelId(model)} ${providerLabel(provider)}`
      .toLowerCase().includes(filter.trim().toLowerCase()));
  const currentProvider = providers.find((provider) => providerId(provider) === target.instanceId);
  const currentModel = supportedModels(currentProvider).find((model) => modelId(model) === target.model);
  const choices = modelOptions(currentModel);
  const shown = currentModel ? { ...defaultTarget(target.instanceId, currentModel).options, ...target.options } : target.options;
  const group = (option, className) => {
    const ranked = reasoningOptionIds.has(option.id) && option.choices.every(({ value }) => effortOrder.includes(value));
    const items = ranked ? [...option.choices].sort((a, b) => effortOrder.indexOf(b.value) - effortOrder.indexOf(a.value)) : option.choices;
    const name = option.label ?? optionLabels[option.id] ?? option.id;
    return h("div", { className: "t3-orchestrator-option-group", key: `${target.instanceId}:${target.model}:${option.id}` },
      h("span", null, name),
      (reasoningOptionIds.has(option.id) ? effortChoices : choiceButtons)(name, items, shown[option.id],
        (value) => change({ ...target, options: { ...shown, [option.id]: value } }), className));
  };
  const reasoning = choices.filter((option) => reasoningOptionIds.has(option.id));
  const variants = choices.filter((option) => !reasoningOptionIds.has(option.id));
  return h("div", { className: "t3-orchestrator-picker", "aria-label": "Choose model and variants", "data-pointer-motion": pointerMotion,
    onPointerDownCapture: (event) => { event.currentTarget.dataset.pointerMotion = "true"; },
    onKeyDownCapture: (event) => { event.currentTarget.dataset.pointerMotion = "false"; },
    onKeyDown: (event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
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
    } },
    h("div", { className: "t3-orchestrator-picker-main" },
      choiceButtons("Model providers", [{ value: "", label: "All providers" }, ...providers.map((provider) => ({
        value: providerId(provider), label: providerLabel(provider),
      }))], providerFilter, setProviderFilter, "t3-orchestrator-picker-rail"),
      h("div", { className: "t3-orchestrator-picker-models" },
        h("input", { type: "search", placeholder: "Search models…", "aria-label": "Search models", autoFocus: true,
          value: filter, onChange: (event) => setFilter(event.target.value) }),
        h("div", { className: "t3-orchestrator-picker-results" },
          models.length ? models.map(({ provider, model }) => {
            const selected = providerId(provider) === target.instanceId && modelId(model) === target.model;
            return h("button", {
              type: "button", key: `${providerId(provider)}:${modelId(model)}`, "aria-pressed": selected,
              onClick: () => { if (!selected) change(defaultTarget(providerId(provider), model)); },
            }, h("span", null, modelLabel(model)), h("small", null, providerLabel(provider)), selected && h("span", { "aria-hidden": true }, "✓"));
          }) : h("p", { role: "status" }, "No matching models."))),
      reasoning.length > 0 && h("div", { className: "t3-orchestrator-picker-reasoning" },
        h("div", { className: "t3-orchestrator-picker-heading" }, "Reasoning", h("small", null, modelLabel(currentModel))),
        reasoning.map((option) => group(option, "t3-orchestrator-reasoning-choices")))),
    h("div", { className: "t3-orchestrator-picker-footer" },
      variants.map((option) => group(option, "t3-orchestrator-segments")),
      h("button", { type: "button", onClick: close }, "Done")));
}

function PresetTable({ lanes, catalog, edit }) {
  const [picker, setPicker] = React.useState(null);
  const pickerTrigger = React.useRef(null);
  const pickerMotion = React.useRef(false);
  const providers = catalog.filter((provider) => provider.enabled !== false && supportedModels(provider).length);
  const newTarget = providers.length ? defaultTarget(providerId(providers[0]), supportedModels(providers[0])[0]) : null;
  const columnCount = edit ? 6 : 5;
  return h("div", { className: "t3-orchestrator-table-scroll", role: "region", "aria-label": "Preset model assignments", tabIndex: 0 },
    h("table", { className: "t3-orchestrator-table" },
      h("thead", null, h("tr", null,
        ["Role group", "Provider", "Model", "Effort", "Variants", ...(edit ? ["Order"] : [])]
          .map((label) => h("th", { key: label, scope: "col" }, label)))),
      Object.entries(laneLabels).map(([lane, name]) => {
        const targets = lanes[lane] ?? [];
        const changeTargets = (next) => edit(lane, next);
        const rows = targets.flatMap((target, index) => {
          const provider = providers.find((item) => providerId(item) === target.instanceId);
          const models = supportedModels(provider);
          const model = models.find((item) => (item.id ?? item.slug) === target.model);
          const label = `${name}, target ${index + 1}`;
          const key = `${lane}:${index}`;
          const isOpen = picker === key;
          const close = () => {
            setPicker(null);
            pickerTrigger.current?.focus();
          };
          const changeTarget = (value) => changeTargets(targets.map((item, at) => at === index ? value : item));
          const move = (direction) => {
            setPicker(null);
            const next = [...targets];
            [next[index], next[index + direction]] = [next[index + direction], next[index]];
            changeTargets(next);
          };
          const shownOptions = target.options;
          const controls = (test) => Object.entries(shownOptions).filter(([id]) => test(id))
            .map(([id, value]) => {
              const descriptor = modelOptions(model).find((item) => item.id === id);
              return h("span", { key: id, title: descriptor?.label ?? optionLabels[id] ?? id },
                descriptor?.choices.find((item) => item.value === value)?.label ?? choiceLabel(value));
            });
          return [h("tr", { key },
            h("th", { scope: "row" }, index === 0 ? name : `Fallback ${index}`),
            h("td", null, provider ? providerLabel(provider) : target.instanceId),
            h("td", null, edit
              ? h("button", { type: "button", "aria-expanded": isOpen, "aria-label": `Choose model for ${label}`,
                className: "t3-orchestrator-model-trigger", onClick: (event) => {
                  event.currentTarget.dataset.pointerMotion = String(event.detail > 0);
                  pickerTrigger.current = event.currentTarget;
                  pickerMotion.current = event.detail > 0;
                  setPicker(isOpen ? null : key);
                } }, model ? modelLabel(model) : target.model, h("span", { className: "t3-orchestrator-chevron", "aria-hidden": true }))
              : model?.name ?? model?.label ?? target.model),
            h("td", null, controls((id) => reasoningOptionIds.has(id))),
            h("td", null, controls((id) => !reasoningOptionIds.has(id))),
            edit && h("td", { className: "t3-orchestrator-row-actions" },
              index === 0 && h("button", { type: "button", disabled: !newTarget, title: "Add fallback",
                "aria-label": `Add ${name} fallback`, onClick: () => changeTargets([...targets, newTarget]) }, "+"),
              h("button", { type: "button", disabled: index === 0, title: "Move up", "aria-label": `Move ${label} up`, onClick: () => move(-1) }, "↑"),
              h("button", { type: "button", disabled: index === targets.length - 1, title: "Move down", "aria-label": `Move ${label} down`, onClick: () => move(1) }, "↓"),
              h("button", { type: "button", "aria-label": `Remove ${label}`,
                title: "Remove target", onClick: () => { setPicker(null); changeTargets(targets.filter((_, at) => at !== index)); } }, "×")),
          ), edit && isOpen && h("tr", { key: `${key}:picker` },
            h("td", { colSpan: columnCount, className: "t3-orchestrator-picker-cell" },
              h(TargetPicker, { target, providers, change: changeTarget, close, pointerMotion: pickerMotion.current })))];
        });
        return h("tbody", { key: lane }, rows,
          targets.length === 0 && h("tr", null,
            h("th", { scope: "row" }, name),
            h("td", { colSpan: edit ? 5 : 4 },
              edit
                ? h("button", { type: "button", disabled: !newTarget, onClick: () => changeTargets([...targets, newTarget]),
                  "aria-label": `Add ${name} target` }, "Add target")
                : "Disabled")),
        );
      }),
    ),
  );
}

function PresetSettings() {
  const all = host.storage.use(presetStorageKey, presets);
  const { map, environmentId, catalog, setEnvironment } = usePresetCatalog();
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
      if (draft.id && latest[id] !== draft.before) throw new Error("This preset changed. Reopen its editor and try again.");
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
      if (!await host.confirm(`Remove “${entry.label}”?\nThreads using this preset will need a new selection.`, { variant: "destructive" })) return;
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

  const button = (label, action, disabled = false) => h("button", { type: "button", onClick: action, disabled: busy || disabled }, label);
  const editor = () => h("form", { onSubmit: save },
        h("label", null, "Preset name", h("input", {
          value: draft.label, required: true, maxLength: 60, disabled: busy, autoFocus: true,
          onChange: (event) => setDraft({ ...draft, label: event.target.value }),
        })),
        !catalog.length && h("p", { role: "status" }, "The provider catalog is unavailable in this environment."),
        h(PresetTable, { lanes: draft.lanes, catalog, edit: (lane, targets) => {
          if (!busy) setDraft({ ...draft, lanes: { ...draft.lanes, [lane]: targets } });
        } }),
        h("div", { className: "t3-orchestrator-settings-actions" },
          h("button", { type: "submit", disabled: busy || !catalog.length, className: "t3-orchestrator-primary" }, "Save preset"),
          button("Cancel", () => { setDraft(null); setNotice(""); })));
  const disclosure = (id, label, body, open = undefined) => h("details", {
    className: "t3-orchestrator-disclosure", key: id, open,
  }, h("summary", { onClick: (event) => {
    event.currentTarget.parentElement.dataset.pointerMotion = event.detail > 0 ? "true" : "false";
  } }, h("span", null, label), h("span", { className: "t3-orchestrator-disclosure-chevron", "aria-hidden": true })),
  h("div", { className: "t3-orchestrator-disclosure-content" }, body));
  return h("section", { className: "t3-orchestrator-settings", "aria-label": "Manage orchestration presets" },
    h("div", { className: "t3-orchestrator-settings-actions t3-orchestrator-settings-toolbar" },
      map?.size > 1 && choiceButtons("Provider environment", [...map.keys()].map((id, index) => ({
        value: id, label: id === host.chat.last()?.environmentId ? "Current environment" : `Environment ${index + 1}`,
      })), environmentId, (id) => { if (!busy) setEnvironment(id); }, "t3-orchestrator-segments"),
      button("Add preset", () => edit(""), Boolean(draft))),
    draft?.id === "" && disclosure("new", "New preset", editor(), true),
    Object.entries(all).map(([id, entry]) => disclosure(id, entry.label, draft?.id === id
      ? editor()
      : [
        h(PresetTable, { key: "preview", lanes: entry.lanes, catalog }),
        h("div", { key: "actions", className: "t3-orchestrator-settings-actions" },
          button("Edit preset", () => edit(id, entry), Boolean(draft)),
          button("Remove preset", () => remove(id, entry), Boolean(draft))),
      ])),
    notice && h("p", { role: "status" }, notice),
  );
}
