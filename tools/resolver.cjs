"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { compileFunction } = require("node:vm");

// T3 0.1.17 checks explicit provider project enablement only at dispatch.
// Move the check inside the candidate loop, before any child can be created.
function* checkAvailability(target, providers, projectId, management, failure) {
  const provider = providers.find(p => p.instanceId === target.providerInstanceId);
  if (!provider || !(yield* management.isProviderInstanceEnabledForProject({
    projectId, instanceId: target.providerInstanceId,
  }))) return yield* failure("provider_unavailable", "Preset provider unavailable for this project.");
  const model = provider.models?.find(m => (m.id ?? m.slug) === target.model);
  if (model?.enabled === false || model?.available === false || model?.availability === "unavailable")
    return yield* failure("model_unavailable", "Preset model is unavailable.");
  if (quotaExhausted({ ...target, instanceId: target.providerInstanceId }, provider, model))
    return yield* failure("provider_unavailable", "Preset target is at its usage limit.");
}

function upgradeResolver(source) {
  const routing = fs.readFileSync(path.join(__dirname, "../routing.js"), "utf8");
  const shared = compileFunction(routing + "\nreturn [resetTime, quotaExhausted]")();
  const start = source.indexOf("      const provider = f.find(p => p.instanceId === target.providerInstanceId);");
  const end = source.indexOf("      const optionsForT3 =", start);
  assert(start >= 0 && end > start, "Unexpected T3EX resolver");
  const body = [...shared, checkAvailability].map(fn => fn.toString().replaceAll("\r\n","\n")).join("\n");
  return source.slice(0,start) + body +
    "\n      yield* checkAvailability(target, f, s.thread.projectId, r, failure$2);\n" + source.slice(end);
}

function guardExplicitTarget(source) {
  const options = '"effort","reasoningEffort","variant"';
  const start = "    return yield* t3xRoute.targets.reduceRight(";
  const end = "      unavailable,\n    );";
  for (const anchor of [options, start, end]) assert.equal(source.split(anchor).length, 2);
  return source
    .replace(options, '"effort","reasoningEffort","thinking","variant"')
    .replace(start, "    const resolved = yield* t3xRoute.targets.reduceRight(")
    .replace(end, () => end + `
    const requested = t.target;
    const selected = resolved.modelSelection;
    const requestedOptions = Array.isArray(requested?.options)
      ? requested.options : Object.entries(requested?.options ?? {}).map(([id,value]) => ({id,value}));
    if (requested &&
        (requested.providerInstanceId !== undefined && requested.providerInstanceId !== selected.instanceId ||
         requested.model !== undefined && requested.model !== selected.model ||
         requestedOptions.some(({id,value}) => !selected.options?.some(o => o.id === id && o.value === value)))) {
      const role = /^\\[([^\\]]+)\\]/.exec(t.title ?? "")?.[1] ?? "this role";
      return yield* failure$2("invalid_request", "The active preset routes " + role + " to " +
        selected.instanceId + "/" + selected.model + ". The requested target conflicts with that route. " +
        "Omit the explicit provider, model and options to use the preset, or change the role's route in Orchestrator Settings.");
    }
    return resolved;`);
}

module.exports = { upgradeResolver, guardExplicitTarget };
