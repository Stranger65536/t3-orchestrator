function parsePreset(label, source, current, id) {
  const name = label.trim();
  if (!name || name.length > 60 || /[\r\n]/.test(name)) {
    throw new Error("Enter a preset name between 1 and 60 characters.");
  }
  if (Object.entries(current).some(([key, value]) => key !== id && value.label.toLowerCase() === name.toLowerCase())) {
    throw new Error("A preset with that name already exists.");
  }
  const lanes = JSON.parse(source);
  const expected = Object.keys(presets["claude-only"].lanes);
  if (!lanes || typeof lanes !== "object" || Object.keys(lanes).length !== expected.length
      || expected.some((lane) => !Array.isArray(lanes[lane]))) {
    throw new Error(`Provide a target list for each lane: ${expected.join(", ")}.`);
  }
  const effortKeys = ["effort", "reasoningEffort", "variant"];
  const allowedEfforts = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra", "ultrathink", "persistent"];
  for (const [lane, targets] of Object.entries(lanes)) {
    for (const target of targets) {
      const { instanceId, model, options } = target ?? {};
      const clean = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9./_:@-]*$/.test(value);
      if (!clean(instanceId) || !clean(model) || !options || typeof options !== "object" || Array.isArray(options)) {
        throw new Error(`${lane}: each target needs an instanceId, model, and options object.`);
      }
      const settings = Object.entries(options).filter(([key]) => effortKeys.includes(key));
      if (settings.length !== 1 || !allowedEfforts.includes(settings[0][1])) {
        throw new Error(`${lane}: ${model} needs one explicit effort, reasoningEffort, or variant.`);
      }
      if (Object.entries(options).some(([key, value]) => !clean(key) || !(typeof value === "boolean" || clean(value)))) {
        throw new Error(`${lane}: options must use named string or boolean values.`);
      }
    }
  }
  return { label: name, lanes };
}

function PresetSettings() {
  const all = host.storage.use(presetStorageKey, presets);
  const [selection, setSelection] = React.useState(() => Object.keys(all)[0] ?? "");
  const [editing, setEditing] = React.useState(false);
  const [label, setLabel] = React.useState("");
  const [source, setSource] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const entry = Object.hasOwn(all, selection) ? all[selection] : null;

  function edit(copy = false) {
    const base = entry ?? presets["claude-only"];
    if (copy) setSelection("");
    setLabel(copy ? "" : base.label);
    setSource(JSON.stringify(base.lanes, null, 2));
    setEditing(true);
    setNotice("");
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const latest = host.storage.get(presetStorageKey, presets);
      const id = selection || crypto.randomUUID();
      if (selection && latest[selection] !== entry) throw new Error("This preset changed. Reopen its editor and try again.");
      const next = parsePreset(label, source, latest, id);
      await host.storage.set(presetStorageKey, { ...latest, [id]: next });
      setSelection(id);
      setEditing(false);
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
    editing
      ? h("form", { onSubmit: save },
        h("label", null, "Preset name", h("input", {
          value: label, required: true, maxLength: 60, disabled: busy, onChange: (event) => setLabel(event.target.value),
        })),
        h("label", null, "Model targets by lane", h("textarea", {
          value: source, rows: 16, spellCheck: false, disabled: busy, onChange: (event) => setSource(event.target.value),
        })),
        h("p", null, "Targets are tried in order. Use [] to disable a lane."),
        h("div", { className: "t3-orchestrator-settings-actions" },
          h("button", { type: "submit", disabled: busy }, "Save preset"),
          button("Cancel", () => { setEditing(false); setNotice(""); })))
      : h("div", { className: "t3-orchestrator-settings-actions" },
        h("select", {
          "aria-label": "Preset to manage", value: entry ? selection : "", disabled: busy,
          onChange: (event) => { setSelection(event.target.value); setNotice(""); },
        }, h("option", { value: "", disabled: true }, "Choose preset"),
        Object.entries(all).map(([id, item]) => h("option", { key: id, value: id }, item.label))),
        button("Add preset", () => edit(true)),
        button("Edit preset", () => edit(), !entry),
        button("Remove preset", remove, !entry)),
    notice && h("p", { role: "status" }, notice),
  );
}
