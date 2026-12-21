const laneLabels = {
  router: "Orchestration", quick: "Quick", build: "Implementation", reasoning: "Planning and reasoning",
  review: "Review", lookup: "Repository lookup", docs: "Documentation", visual: "Visual review",
};
const effortOptionIds = new Set(["effort", "reasoningEffort", "variant"]);
const variantOptionIds = new Set(["serviceTier", "fastMode", "fast", "speed"]);
const optionLabels = { effort: "Effort", reasoningEffort: "Effort", variant: "Variant", serviceTier: "Speed", fastMode: "Fast mode", fast: "Fast mode", speed: "Speed" };

function choiceLabel(value) {
  if (value === "priority") return "Fast";
  if (value === "default") return "Standard";
  if (value === true) return "On";
  if (value === false) return "Off";
  return value;
}

function optionChoices(model, descriptor) {
  return optionValues(model, descriptor.id)
    .filter((value) => value !== "auto" && value !== "t3:default" && value !== "")
    .map((value) => ({
      value,
      label: value === "priority" ? "Fast" : descriptor.options?.find(({ id }) => id === value)?.label ?? choiceLabel(value),
    }));
}

function modelOptions(model) {
  if (!model) return [];
  return (model.capabilities?.optionDescriptors ?? model.options ?? [])
    .filter((option) => effortOptionIds.has(option.id) || variantOptionIds.has(option.id))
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

function choiceSelect(label, value, choices, change) {
  const encode = (choice) => JSON.stringify(choice);
  return h("select", { "aria-label": label, value: encode(value), disabled: !change,
    onChange: (event) => change(JSON.parse(event.target.value)) },
  !choices.some((option) => option.value === value) && h("option", { value: encode(value), disabled: true }, value == null ? "Choose…" : `${value} (unavailable)`),
  choices.map((option) => h("option", { key: encode(option.value), value: encode(option.value) }, option.label)));
}

function PresetTable({ lanes, catalog, edit }) {
  const providers = catalog.filter((provider) => provider.enabled !== false && supportedModels(provider).length);
  const providerChoices = providers.map((provider) => ({ value: providerId(provider), label: providerLabel(provider) }));
  const newTarget = providers.length ? defaultTarget(providerId(providers[0]), supportedModels(providers[0])[0]) : null;
  return h("div", { className: "t3-orchestrator-table-scroll", role: "region", "aria-label": "Preset model assignments", tabIndex: 0 },
    h("table", { className: "t3-orchestrator-table" },
      h("thead", null, h("tr", null,
        ["Role group", "Provider", "Model", "Effort", "Options", ...(edit ? ["Order"] : [])]
          .map((label) => h("th", { key: label, scope: "col" }, label)))),
      Object.entries(laneLabels).map(([lane, name]) => {
        const targets = lanes[lane] ?? [];
        const changeTargets = (next) => edit(lane, next);
        const rows = targets.map((target, index) => {
          const provider = providers.find((item) => providerId(item) === target.instanceId);
          const models = supportedModels(provider);
          const model = models.find((item) => (item.id ?? item.slug) === target.model);
          const label = `${name}, target ${index + 1}`;
          const changeTarget = (value) => changeTargets(targets.map((item, at) => at === index ? value : item));
          const move = (direction) => {
            const next = [...targets];
            [next[index], next[index + direction]] = [next[index + direction], next[index]];
            changeTargets(next);
          };
          const shownOptions = edit && model
            ? { ...defaultTarget(target.instanceId, model).options, ...target.options } : target.options;
          const controls = (test) => Object.entries(shownOptions).filter(([id]) => test(id))
            .map(([id, value]) => {
              const descriptor = modelOptions(model).find((item) => item.id === id);
              const name = descriptor?.label ?? optionLabels[id] ?? id;
              return edit ? h("label", { key: id }, !effortOptionIds.has(id) && name,
                choiceSelect(`${label}: ${name}`, value, descriptor?.choices ?? [],
                  descriptor && ((next) => changeTarget({ ...target, options: { ...shownOptions, [id]: next } }))))
                : h("span", { key: id }, descriptor?.choices.find((item) => item.value === value)?.label ?? choiceLabel(value));
            });
          return h("tr", { key: index },
            h("th", { scope: "row" }, index === 0 ? name : `Fallback ${index}`),
            h("td", null, edit
              ? choiceSelect(`${label}: provider`, target.instanceId, providerChoices, (id) => {
                const next = providers.find((item) => providerId(item) === id);
                changeTarget(defaultTarget(id, supportedModels(next)[0]));
              }) : provider ? providerLabel(provider) : target.instanceId),
            h("td", null, edit
              ? choiceSelect(`${label}: model`, target.model, models.map((item) => ({
                value: item.id ?? item.slug, label: item.name ?? item.label ?? item.id ?? item.slug,
              })), (id) => changeTarget(defaultTarget(target.instanceId, models.find((item) => (item.id ?? item.slug) === id))))
              : model?.name ?? model?.label ?? target.model),
            h("td", null, controls((id) => effortOptionIds.has(id))),
            h("td", null, controls((id) => !effortOptionIds.has(id))),
            edit && h("td", { className: "t3-orchestrator-row-actions" },
              index === 0 && h("button", { type: "button", disabled: !newTarget, title: "Add fallback",
                "aria-label": `Add ${name} fallback`, onClick: () => changeTargets([...targets, newTarget]) }, "+"),
              h("button", { type: "button", disabled: index === 0, title: "Move up", "aria-label": `Move ${label} up`, onClick: () => move(-1) }, "↑"),
              h("button", { type: "button", disabled: index === targets.length - 1, title: "Move down", "aria-label": `Move ${label} down`, onClick: () => move(1) }, "↓"),
              h("button", { type: "button", "aria-label": `Remove ${label}`,
                title: "Remove target", onClick: () => changeTargets(targets.filter((_, at) => at !== index)) }, "×")),
          );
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
  const [selection, setSelection] = React.useState(() => Object.keys(all)[0] ?? "");
  const [draft, setDraft] = React.useState(null);
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const entry = Object.hasOwn(all, selection) ? all[selection] : null;

  function edit(copy = false) {
    const base = entry ?? presets["claude-only"];
    setDraft({ id: copy ? "" : selection, before: base, label: copy ? "" : base.label, lanes: structuredClone(base.lanes) });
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
      setSelection(id);
      setDraft(null);
      setNotice(`Saved ${next.label}.`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!entry) return;
    setBusy(true);
    setNotice("");
    try {
      if (!await host.confirm(`Remove “${entry.label}”?\nThreads using this preset will need a new selection.`, { variant: "destructive" })) return;
      const latest = host.storage.get(presetStorageKey, presets);
      if (latest[selection] !== entry) throw new Error("This preset changed. Select it again before removing.");
      const remaining = { ...latest };
      delete remaining[selection];
      await host.storage.set(presetStorageKey, remaining);
      setSelection(Object.keys(remaining)[0] ?? "");
      setNotice(`Removed ${entry.label}.`);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  const button = (label, action, disabled = false) => h("button", { type: "button", onClick: action, disabled: busy || disabled }, label);
  return h("section", { className: "t3-orchestrator-settings", "aria-label": "Manage orchestration presets" },
    h("div", { className: "t3-orchestrator-settings-actions" },
      choiceSelect("Preset to preview", entry ? selection : "", Object.entries(all).map(([id, preset]) => ({ value: id, label: preset.label })),
        !draft && !busy ? (id) => { setSelection(id); setNotice(""); } : null),
      map?.size > 1 && choiceSelect("Provider environment", environmentId, [...map.keys()].map((id, index) => ({
        value: id, label: id === host.chat.last()?.environmentId ? "Current environment" : `Environment ${index + 1}`,
      })), busy ? null : setEnvironment),
      !draft && button("Add preset", () => edit(true)),
      !draft && button("Edit preset", () => edit(), !entry),
      !draft && button("Remove preset", remove, !entry)),
    draft
      ? h("form", { onSubmit: save },
        h("label", null, "Preset name", h("input", {
          value: draft.label, required: true, maxLength: 60, disabled: busy,
          onChange: (event) => setDraft({ ...draft, label: event.target.value }),
        })),
        !catalog.length && h("p", { role: "status" }, "The provider catalog is unavailable in this environment."),
        h(PresetTable, { lanes: draft.lanes, catalog, edit: (lane, targets) => {
          if (!busy) setDraft({ ...draft, lanes: { ...draft.lanes, [lane]: targets } });
        } }),
        h("div", { className: "t3-orchestrator-settings-actions" },
          h("button", { type: "submit", disabled: busy || !catalog.length, className: "t3-orchestrator-primary" }, "Save preset"),
          button("Cancel", () => { setDraft(null); setNotice(""); })))
      : entry && h(PresetTable, { lanes: entry.lanes, catalog }),
    notice && h("p", { role: "status" }, notice),
  );
}
