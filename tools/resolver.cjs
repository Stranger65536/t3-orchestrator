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
module.exports = { upgradeResolver };
