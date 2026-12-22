// This module is packaged with routing.js and runs in the T3EX server process.
// The archive bridge only supplies authenticated user commands and live providers.
const mobileKey = Symbol.for("t3-orchestrator.mobile.v1");
const mobileCommands = [
  {name:"t3-orchestrator-mode", field:"role", description:"View or change the Orchestrator role"},
  {name:"t3-orchestrator-preset", field:"preset", description:"View or change the Orchestrator preset"},
];

function mobileChoices(field, configs) {
  return field === "role"
    ? ["orchestrator", "planner", "builder", "quick", ...participantRoles.filter(id => !Object.hasOwn(modes, id))]
        .map(id => [id, roleLabel(id)])
    : [["default", "Default"], ...Object.entries(configs).map(([id, item]) => [id, item.label])];
}

function routeLabel({role, preset}, configs) {
  return roleLabel(role) + " · " + (preset === "default" ? "Default" : configs[preset].label);
}

function mobileSelection(status, thread, configs) {
  const current = status.selection;
  let preset = current?.preset ?? "default";
  if (!current && status.policy) {
    preset = Object.keys(configs).find(id =>
      presetMatchesPolicy(id, configs, status.policy));
    if (!preset) throw new Error("Open this thread in T3EX to sync its saved preset.");
  }
  if (preset !== "default" && !Object.hasOwn(configs, preset))
    preset = "default";
  return { role: selectedRole(current ?? {}, thread), preset, revision: current?.revision ?? null };
}

function mobileQuestion(field, selection, configs) {
  const name = field === "role" ? "role" : "preset";
  const digest = sha256(JSON.stringify([selection, configs])).slice(0, 24);
  const options = mobileChoices(field, configs).map(([id, label], index) => {
    const current = selection[field] === id;
    return {
      label: (current ? "✓ " : "") + (label === "Cancel" ? "Preset · Cancel" : label),
      description: current ? "Current " + name : field === "role" ? roles[id][1] :
        id === "default" ? "Use the model selected in T3" : "Use this preset for this thread",
      value: "choice-" + index,
    };
  });
  return {
    id: "t3o-" + field + "-" + digest, header: "Orchestrator",
    question: "Current setup — " + routeLabel(selection, configs) + ". Which " + name + " should this thread use?",
    options: [...options, {label: "Cancel", value: "cancel", description: "Keep the current setup"}],
    multiSelect: false, allowCustomAnswer: false, required: true,
  };
}

function mobileAnswer(command, item, selection, configs) {
  const question = item?.questions?.[0];
  const field = question?.id.startsWith("t3o-role-") ? "role" : "preset";
  const answers = command.answers?.[question?.id];
  const values = [answers?.answers ?? answers].flat();
  if (command.decision === "cancel" || command.decision === "decline" ||
      (values.length === 1 && ["Cancel", "cancel"].includes(values[0]))) return null;
  const expected = mobileQuestion(field, selection, configs);
  if (question?.id !== expected.id) throw new Error("Setup changed. Cancel and reopen the picker.");
  const matches = expected.options.filter(o => o.value === values[0] || o.label === values[0]);
  if (values.length !== 1 || matches.length !== 1 || Object.keys(command.answers).length !== 1)
    throw new Error("Choose one listed option or Cancel.");
  const [id] = mobileChoices(field, configs)[expected.options.indexOf(matches[0])];
  return { ...selection, [field]: id };
}

function mobileBridge(t3x) {
  const catalogFile = path.join(t3x.dataDir, "mobile-presets.json");
  const environmentFile = path.resolve(t3x.dataDir, "../../../environment-id");
  let published;
  async function publish(configs) {
    const encoded = JSON.stringify(configs);
    if (encoded === published) return;
    for (const id of Object.keys(configs)) {
      if (id === "default" || !configs[id]?.label || !configs[id]?.lanes) throw new Error("Invalid preset.");
      delegationPolicy(id, configs);
    }
    await fsp.mkdir(t3x.dataDir, { recursive: true });
    await writeJson(catalogFile, configs);
    published = encoded;
  }
  async function handle(command, thread, providers, item) {
    const scope = { environmentId: (await fsp.readFile(environmentFile, "utf8")).trim(), threadId: thread.id };
    const configs = upgradePresetCatalog(await readJson(catalogFile) ?? presets);
    const status = await t3x.delegation.status(scope);
    const current = mobileSelection(status, thread, configs);
    const field = !command.attachments?.length && mobileCommands.find(({name}) => command.text?.trim() === "/" + name)?.field;
    if (field) return { question: mobileQuestion(field, current, configs) };
    const next = item ? mobileAnswer(command, item, current, configs) : current;
    if (!next) return { cancelled: true };
    const { parent, interaction } = prepareTurn(next.role, next.preset, providers, configs);
    const policy = delegationPolicy(next.preset, configs);
    const changed = item && (current.role !== next.role || current.preset !== next.preset);
    if (changed || JSON.stringify(policy) !== JSON.stringify(status.policy)) {
      await t3x.delegation.update({
        ...scope, policy, expectedRevision: current.revision,
        selection: { ...next, revision: changed ? randomUUID() : current.revision },
      });
    }
    return {
      interactionMode: interaction, label: routeLabel(next, configs),
      ...(parent ? {modelSelection: selectionFor(parent, command.modelSelection ?? thread.modelSelection)} : {}),
    };
  }
  async function recover(thread, failedSelection, failure, providers) {
    const scope = { environmentId: (await fsp.readFile(environmentFile, "utf8")).trim(), threadId: thread.id };
    const configs = upgradePresetCatalog(await readJson(catalogFile) ?? presets);
    const status = await t3x.delegation.status(scope);
    const current = mobileSelection(status, thread, configs);
    const preset = configs[current.preset];
    if (current.preset === "default" || !preset) return null;
    const rows = preset.lanes[roles[current.role]?.[0]] ?? [];
    const index = rows.findIndex(row => modelKey(row) === modelKey(failedSelection));
    if (index < 0) return null;
    const available = candidatesFor(preset, current.role, providers, false);
    const failedKey = blockKey(failedSelection, failure);
    const earlierModels = new Set(rows.slice(0, index + 1).map(modelKey));
    const next = rows.slice(index + 1).find(row => available.includes(row) &&
      !earlierModels.has(modelKey(row)) &&
      (failedKey !== "provider:" + row.instanceId));
    return next ? selectionFor(next, failedSelection) : null;
  }
  return { publish, handle, recover, commands:mobileCommands.map(({name, description}) => ({name, description})) };
}
