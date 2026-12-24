const threadOptionIds = new Set(["agent", "role", "cyberAccessProgram"]);
const modes = {
  builder: { label: "Build", interaction: "default" },
  planner: { label: "Plan", interaction: "plan" },
  orchestrator: { label: "Orchestrator", interaction: "default" },
  quick: { label: "Quick", interaction: "default" },
};

function claude(model, version, effort) {
  return { instanceId: "claudeAgent", model: `claude-${model}-${version}`, options: { effort } };
}

function codex(model, reasoningEffort, fast = false) {
  return {
    instanceId: "codex",
    model,
    options: { reasoningEffort, ...(fast ? { serviceTier: "priority" } : {}) },
  };
}

function deepseek(variant) {
  return {
    instanceId: "opencode",
    model: "openrouter/deepseek/deepseek-v4.1-flash-1214",
    options: { variant },
  };
}

function deepseekPi(thinking) {
  return {
    instanceId: "pi",
    model: "openrouter/deepseek/deepseek-v4.1-flash-1214",
    options: { thinking },
  };
}

function antigravity(model) {
  return {
    instanceId: "antigravity",
    model,
    options: {},
  };
}

const opus = claude("opus", "5-6", "high");
const sonnet = claude("sonnet", "5-6", "medium");
const haiku = claude("haiku", "5-5", "low");
const haikuDocs = claude("haiku", "5-5", "medium");
const astra = codex("gpt-6.3-astra", "high");
const solQuick = codex("gpt-6.2-sol", "medium", true);
const solBuild = codex("gpt-6.2-sol", "high", true);
const luna = codex("gpt-6-luna", "low", true);
const lunaDocs = codex("gpt-6-luna", "medium", true);
const deepHigh = deepseek("high");
const deepMax = deepseek("max");
const deepPiHigh = deepseekPi("high");
const deepPiMax = deepseekPi("max");
const neonHigh = antigravity("gemini-4-neon-high");
const neonExtra = antigravity("gemini-4-neon-xhigh");
const carbonHigh = antigravity("gemini-4-carbon-high");
const heliumHigh = antigravity("gemini-helium-high");
const heliumMedium = antigravity("gemini-helium-medium");
const heliumLow = antigravity("gemini-helium-low");
const hydrogenHigh = antigravity("gemini-4-hydrogen-high");
const hydrogenMedium = antigravity("gemini-4-hydrogen-medium");
const hydrogenLow = antigravity("gemini-4-hydrogen-low");
const antigravityOpusMax = antigravity("claude-opus-5-5-max");

// Each role selects one lane. Each preset gives that lane an ordered chain of exact targets.
const presets = {
  "claude-only": {
    label: "Claude",
    lanes: {
      router: [sonnet],
      quick: [sonnet],
      build: [sonnet],
      reasoning: [opus],
      review: [opus],
      lookup: [haiku],
      docs: [haikuDocs],
      visual: [sonnet],
    },
  },
  "codex-only": {
    label: "Codex",
    lanes: {
      router: [solQuick],
      quick: [solQuick],
      build: [solBuild],
      reasoning: [astra],
      review: [astra],
      lookup: [luna],
      docs: [lunaDocs],
      visual: [solBuild],
    },
  },
  "deepseek-opencode-only": {
    label: "DeepSeek (OpenCode)",
    lanes: {
      router: [deepHigh],
      quick: [deepHigh],
      build: [deepMax],
      reasoning: [deepMax],
      review: [deepMax],
      lookup: [deepHigh],
      docs: [deepHigh],
      visual: [],
    },
  },
  "deepseek-pi-only": {
    label: "DeepSeek (Pi)",
    lanes: {
      router: [deepPiHigh],
      quick: [deepPiHigh],
      build: [deepPiMax],
      reasoning: [deepPiMax],
      review: [deepPiMax],
      lookup: [deepPiHigh],
      docs: [deepPiHigh],
      visual: [],
    },
  },
  "antigravity-only": {
    label: "Antigravity",
    lanes: {
      router: [neonHigh, carbonHigh],
      quick: [heliumMedium, hydrogenMedium],
      build: [heliumHigh, hydrogenHigh],
      reasoning: [neonExtra, carbonHigh],
      review: [carbonHigh, antigravityOpusMax],
      lookup: [heliumLow, hydrogenLow],
      docs: [hydrogenMedium, heliumMedium],
      visual: [neonHigh, carbonHigh],
    },
  },
  "mixed-claude-codex": {
    label: "Claude ➔ Codex",
    lanes: {
      router: [sonnet, solQuick],
      quick: [sonnet, solQuick],
      build: [sonnet, solBuild],
      reasoning: [opus, astra],
      review: [opus, astra],
      lookup: [luna, haiku],
      docs: [lunaDocs, haikuDocs],
      visual: [sonnet, solBuild],
    },
  },
};

const formerPresetLabels = {
  "claude-only": ["Claude only"],
  "codex-only": ["Codex only"],
  "deepseek-opencode-only": ["DeepSeek", "DeepSeek 1214 via OpenCode"],
  "mixed-claude-codex": ["Claude + Codex"],
};

// Upgrade stock presets while preserving deleted presets and edited routes.
const legacyPresets = Object.fromEntries(
  ["claude-only", "mixed-claude-codex"].map(id => [
    id,
    JSON.parse(JSON.stringify({ ...presets[id], label: formerPresetLabels[id][0] })
      .replace(/claude-(opus|sonnet)-5-6/g, "claude-$1-5-5")),
  ])
);
legacyPresets["antigravity-only"] = {
  label: "Antigravity",
  lanes: {
    router: [antigravity("gemini-3.8-flash-high")],
    quick: [antigravity("gemini-3.8-flash-high")],
    build: [antigravity("gemini-4-argon")],
    reasoning: [antigravity("gemini-4-carbon")],
    review: [antigravity("gemini-4-carbon")],
    lookup: [antigravity("gemini-3.8-flash-low")],
    docs: [antigravity("gemini-3.8-flash-medium")],
    visual: [antigravity("gemini-4-argon")],
  },
};
const upgradedCatalogs = new WeakMap();

function upgradePresetCatalog(configs) {
  if (upgradedCatalogs.has(configs)) return upgradedCatalogs.get(configs);
  let result = configs;
  for (const [id, legacy] of Object.entries(legacyPresets)) {
    if (JSON.stringify(configs[id]) === JSON.stringify(legacy))
      result = { ...result, [id]: presets[id] };
  }
  for (const [id, labels] of Object.entries(formerPresetLabels)) {
    if (labels.includes(result[id]?.label))
      result = { ...result, [id]: { ...result[id], label: presets[id].label } };
  }
  upgradedCatalogs.set(configs, result);
  return result;
}

function presetMatchesPolicy(id, configs, policy) {
  const recorded = JSON.stringify(policy);
  const current = delegationPolicy(id, configs);
  if (JSON.stringify(current) === recorded) return true;
  if (Object.hasOwn(formerPresetLabels, id) && current?.label === presets[id].label &&
      formerPresetLabels[id].some(label => JSON.stringify({ ...current, label }) === recorded)) return true;
  return Object.hasOwn(legacyPresets, id) && JSON.stringify(configs[id]) === JSON.stringify(presets[id]) &&
    JSON.stringify(delegationPolicy(id, legacyPresets)) === recorded;
}

const roles = {
  orchestrator: ["router", "Coordinate the task, select applicable specialists, and verify the result."],
  quick: ["quick", "Handle one small, clearly bounded task. Use at most one child if needed."],
  planner: ["reasoning", "Produce a plan with scope, dependencies, acceptance criteria, and verification."],
  "plan-consultant": ["reasoning", "Clarify requirements and identify gaps before the plan is written."],
  "plan-reviewer": ["review", "Independently assess plan completeness, assumptions, and acceptance criteria."],
  oracle: ["reasoning", "Advise on a difficult architecture or debugging decision using concrete evidence."],
  explorer: [
    "lookup",
    "Find local files, symbols, and callers. Return concise path and line evidence.",
    "Use structural-search or an existing Graphify index when appropriate.",
  ],
  librarian: [
    "docs",
    "Answer a specific external API or dependency question for the version pinned by the project.",
    "Use Context7 first when available. Fall back to official docs or upstream source and return versioned citations. Share the result so other roles can reuse it.",
  ],
  builder: [
    "build",
    "Implement and verify one bounded change.",
    "Load applicable project skills and use TDD when the task calls for it.",
  ],
  "test-engineer": [
    "build",
    "Author or run scoped behavior tests. Keep application edits with Builder.",
    "Use the project test runner or Playwright when the task calls for it.",
  ],
  "code-reviewer": [
    "review",
    "Independently review the diff and verification evidence. Return actionable findings with paths and lines.",
  ],
  "security-reviewer": ["review", "Perform a defensive source review and report hardening recommendations."],
  "build-helper": ["build", "Diagnose and repair a scoped build-tool failure.", "Use build-debug when available."],
  "npm-helper": ["build", "Diagnose a scoped Node or dependency failure.", "Use npm-debug when available."],
  "ci-helper": [
    "build",
    "Diagnose a scoped CI failure from its configuration and logs.",
    "Use github-actions-cicd when available.",
  ],
  "multimodal-reviewer": [
    "visual",
    "Inspect supplied visual evidence. Require an image-capable target for image inputs.",
    "Use Playwright evidence or relevant visual-review skills when available.",
  ],
  profiler: ["lookup", "Summarize project layout and tooling when there is no useful map yet."],
  "plan-writer": ["reasoning", "Record or update the approved plan only in its agreed location."],
  "comprehension-coach": ["docs", "Explain the change or check the user's understanding when requested."],
};

const writeRoles = new Set(["builder", "test-engineer", "build-helper", "npm-helper", "ci-helper", "plan-writer"]);
const participantRoles = Object.keys(roles).filter((role) => role !== "orchestrator" && role !== "quick");
const planRoles = new Set(["explorer", "librarian", "plan-consultant", "plan-reviewer", "oracle"]);
const quickRoles = new Set(["explorer", "librarian", "builder"]);
const presetStorageKey = "presets";

function roleLabel(role) {
  return (
    modes[role]?.label ??
    { "ci-helper": "CI Helper", "npm-helper": "npm Helper" }[role] ??
    role
      .split("-")
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join(" ")
  );
}

function roleFromTitle(title) {
  if (typeof title !== "string") return null;
  const name = /^\[([^\]]+)\]/.exec(title)?.[1];
  return name ? Object.keys(roles).find((role) => roleLabel(role) === name) ?? null : null;
}

function selectedRole(saved, thread) {
  const legacy = saved.mode === "build" ? "builder" : saved.mode === "plan" ? "planner" : saved.mode;
  const role = saved.role ?? legacy;
  if (Object.hasOwn(roles, role)) return role;
  const agent = thread?.modelSelection?.options?.find(({ id }) => id === "agent" || id === "role")?.value;
  const aliases = {
    build: "builder",
    code: "builder",
    hephaestus: "builder",
    "developer-fixer": "builder",
    plan: "planner",
    prometheus: "planner",
    sisyphus: "orchestrator",
    atlas: "orchestrator",
    "orchestrator-quick": "quick",
    explore: "explorer",
    momus: "plan-reviewer",
    metis: "plan-consultant",
  };
  const modelRole = Object.hasOwn(aliases, agent) ? aliases[agent] : agent;
  return (
    roleFromTitle(thread?.title) ??
    (Object.hasOwn(roles, modelRole) ? modelRole : thread?.interactionMode === "plan" ? "planner" : "orchestrator")
  );
}

function optionValues(model, id) {
  const descriptor = (model.capabilities?.optionDescriptors ?? model.options ?? []).find(
    (option) => option.id === id
  );
  return (
    descriptor?.values ??
    descriptor?.options?.map((option) => option.id) ??
    (descriptor?.type === "boolean" ? [false, true] : [])
  );
}

function matchesTarget(target, catalog, child) {
  const provider = catalog.find((item) => (item.instanceId ?? item.providerInstanceId) === target.instanceId);
  if (!provider || provider.enabled === false || (child && provider.canRunChildTask === false)) return false;
  const model = provider.models?.find((item) => (item.id ?? item.slug) === target.model);
  return Boolean(
    model && model.supportsTextGeneration !== false &&
    Object.entries(target.options).every(([id, value]) => optionValues(model, id).includes(value))
  );
}

function candidatesFor(preset, role, catalog, child = true) {
  const lane = roles[role]?.[0];
  return (preset.lanes[lane] ?? []).filter(
    (target) => matchesTarget(target, catalog, child) && eligible(target, catalog)
  );
}

function prepareTurn(role, presetId, catalog, availablePresets = presets, allowed = () => true) {
  if (!Object.hasOwn(roles, role) || (presetId !== "default" && !Object.hasOwn(availablePresets, presetId))) {
    throw new Error("Choose a role and preset.");
  }
  const preset = presetId === "default" ? null : availablePresets[presetId];
  const interaction = modes[role]?.interaction ?? (writeRoles.has(role) ? "default" : "plan");
  const parent = preset ? candidatesFor(preset, role, catalog, false).find(allowed) : null;
  if (preset && !parent)
    throw new Error(`The provider catalog has no exact target for ${roleLabel(role)} in ${preset.label}.`);

  return { parent, interaction };
}

function modelKey(target) {
  return JSON.stringify([target?.instanceId, target?.model]);
}

const maxLaneTargets = 32;

function rowKey(target) {
  const options = Array.isArray(target.options)
    ? target.options.map(({id,value}) => [id,value]) : Object.entries(target.options);
  return JSON.stringify([target.instanceId, target.model,
    options.filter(([id]) => !threadOptionIds.has(id)).sort(([a],[b]) => a.localeCompare(b))]);
}

function blockKey(target, failure) {
  if (failure.scope === "provider") return "provider:" + target.instanceId;
  if (failure.scope === "row" || failure.scope === "option") return rowKey(target);
  if (failure.scope === "model" || failure.class === "usage_limit" || failure.status === 429 ||
      /quota|rate_limit|usage_limit|model_not_found/.test(failure.code ?? "")) return modelKey(target);
  return rowKey(target);
}

function quotaRejection(error) {
  return error.class === "usage_limit" || error.status === 429 ||
    /^(rate_limit_exceeded|quota_exceeded|usage_limit|insufficient_quota|subscription_sharing_usage_limit_exceeded)$/i
      .test(error.code ?? "");
}

function quotaSnapshot(target, catalog) {
  const provider = catalog.find(p => providerId(p) === target.instanceId);
  const model = provider?.models?.find(m => modelId(m) === target.model);
  const windows = [...(provider?.usageLimits?.windows ?? []), ...(model?.usageLimits?.windows ?? [])]
    .filter(w => Number.isFinite(w.usedPercent) &&
      (!w.modelIds?.length || w.modelIds.includes(target.model)) &&
      (!w.providerIds?.length || w.providerIds.some(id =>
        [target.instanceId, provider?.driver, model?.subProvider].includes(id))));
  return {
    provider, model,
    signature: windows.length ? JSON.stringify(windows.map(w => JSON.stringify([w.usedPercent, w.resetsAt])).sort()) : null,
  };
}

function rememberRejection(blocks, target, failure, catalog, now = Date.now()) {
  const delay = rejectionDelay(failure, now);
  if (!delay) return;
  const quota = quotaRejection(failure);
  const signature = quota ? quotaSnapshot(target, catalog).signature : null;
  // The live catalog independently blocks full windows. Try again after a short
  // cooldown when a rejection has no matching usage telemetry.
  blocks.set(blockKey(target, failure), {
    until: now + (quota ? Math.min(delay, 60000) : delay),
    target: quota ? target : null,
    signature,
  });
}

function refreshRejections(blocks, catalog, now = Date.now()) {
  for (const [key, block] of blocks) {
    if (block.until <= now) {
      blocks.delete(key);
      continue;
    }
    if (!block.target) continue;
    const { provider, model, signature } = quotaSnapshot(block.target, catalog);
    if (signature !== null && signature !== block.signature &&
        !quotaExhausted(block.target, provider, model, now)) blocks.delete(key);
  }
}

function rowAvailable(target, tried, blocks, now = Date.now()) {
  const key = rowKey(target);
  return !tried.has(key) && ![key, modelKey(target), "provider:" + target.instanceId]
    .some(k => blocks.get(k)?.until > now);
}

// Shared with the generated T3EX resolver.
function resetTime(value) {
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  return Date.parse(value);
}

function rejectionDelay(error, now = Date.now()) {
  const code = String(error.code ?? "").toLowerCase();
  if (/content|safety|moderation|budget|spend_cap/.test(code)) return 0;
  const usage = quotaRejection(error);
  const access =
    /^(provider_unavailable|model_unavailable|model_not_found|model_not_allowed|model_access_denied|model_policy_denied|unsupported_model|model_not_enabled)$/.test(
      code
    );
  if (!usage && !access) return 0;
  const reset = resetTime(error.resetAt ?? error.resetsAt);
  if (Number.isFinite(reset)) return Math.max(0, reset - now);
  return error.retryAfterMs > 0 ? Number(error.retryAfterMs) : usage ? 60000 : 300000;
}

function eligible(target, catalog, now = Date.now()) {
  const provider = catalog.find((p) => providerId(p) === target.instanceId);
  if (
    !provider ||
    provider.installed === false ||
    provider.status === "error" ||
    provider.status === "disabled" ||
    provider.availability === "unavailable" ||
    provider.auth?.status === "unauthenticated"
  )
    return false;
  const model = provider.models?.find((m) => modelId(m) === target.model);
  if (!model || model.enabled === false || model.available === false || model.availability === "unavailable")
    return false;
  return !quotaExhausted(target, provider, model, now);
}

function quotaExhausted(target, provider, model, now = Date.now()) {
  return [...(provider?.usageLimits?.windows ?? []), ...(model?.usageLimits?.windows ?? [])].some(w => {
    if (!(w.usedPercent >= 100) || resetTime(w.resetsAt) <= now) return false;
    if (w.modelIds?.length && !w.modelIds.includes(target.model)) return false;
    return !w.providerIds?.length ||
      w.providerIds.some(id => [target.instanceId, provider?.driver, model?.subProvider].includes(id));
  });
}

function selectionFor(target, previous) {
  const options = new Map(
    modelKey(target) === modelKey(previous)
      ? previous.options?.filter(o => threadOptionIds.has(o.id)).map(o => [o.id, o.value])
      : []
  );
  for (const [id, value] of Object.entries(target.options)) options.set(id, value);
  return {
    instanceId: target.instanceId,
    model: target.model,
    options: [...options].map(([id, value]) => ({ id, value })),
  };
}

function providerId(provider) {
  return provider.instanceId ?? provider.providerInstanceId;
}

function modelId(model) {
  return model.id ?? model.slug;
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
