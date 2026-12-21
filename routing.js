const modes = {
  builder: { label: "Build", interaction: "default" },
  planner: { label: "Plan", interaction: "plan" },
  orchestrator: { label: "Orchestrator", interaction: "default" },
  quick: { label: "Quick", interaction: "default" },
};

function claude(model, effort) {
  return { instanceId: "claudeAgent", model: `claude-${model}-5-5`, options: { effort } };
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

const opus = claude("opus", "high");
const sonnet = claude("sonnet", "medium");
const haiku = claude("haiku", "low");
const haikuDocs = claude("haiku", "medium");
const astra = codex("gpt-6.3-astra", "high");
const solQuick = codex("gpt-6.2-sol", "medium", true);
const solBuild = codex("gpt-6.2-sol", "high", true);
const luna = codex("gpt-6-luna", "low", true);
const lunaDocs = codex("gpt-6-luna", "medium", true);
const deepHigh = deepseek("high");
const deepMax = deepseek("max");

// Each role selects one lane. Each preset gives that lane an ordered chain of exact targets.
const presets = {
  "claude-only": {
    label: "Claude only",
    lanes: {
      router: [sonnet], quick: [sonnet], build: [sonnet], reasoning: [opus],
      review: [opus], lookup: [haiku], docs: [haikuDocs], visual: [sonnet],
    },
  },
  "codex-only": {
    label: "Codex only",
    lanes: {
      router: [solQuick], quick: [solQuick], build: [solBuild], reasoning: [astra],
      review: [astra], lookup: [luna], docs: [lunaDocs], visual: [solBuild],
    },
  },
  "deepseek-opencode-only": {
    label: "DeepSeek 1214 via OpenCode",
    lanes: {
      router: [deepHigh], quick: [deepHigh], build: [deepMax], reasoning: [deepMax],
      review: [deepMax], lookup: [deepHigh], docs: [deepHigh], visual: [],
    },
  },
  "mixed-claude-codex": {
    label: "Claude + Codex",
    lanes: {
      router: [sonnet, solQuick], quick: [sonnet, solQuick], build: [sonnet, solBuild],
      reasoning: [opus, astra], review: [opus, astra], lookup: [luna, haiku],
      docs: [lunaDocs, haikuDocs], visual: [sonnet, solBuild],
    },
  },
};

const roles = {
  orchestrator: ["router", "Coordinate the task, select applicable specialists, and verify the result."],
  quick: ["quick", "Handle one small, clearly bounded task. Use at most one child if needed."],
  planner: ["reasoning", "Produce a plan with scope, dependencies, acceptance criteria, and verification."],
  "plan-consultant": ["reasoning", "Clarify requirements and identify gaps before the plan is written."],
  "plan-reviewer": ["review", "Independently assess plan completeness, assumptions, and acceptance criteria."],
  oracle: ["reasoning", "Advise on a difficult architecture or debugging decision using concrete evidence."],
  explorer: ["lookup", "Find local files, symbols, and callers. Return concise path and line evidence.", "Use structural-search or an existing Graphify index when appropriate."],
  librarian: ["docs", "Answer a specific external API or dependency question for the version pinned by the project.", "Use Context7 first when available. Fall back to official docs or upstream source and return versioned citations. Share the result so other roles can reuse it."],
  builder: ["build", "Implement and verify one bounded change.", "Load applicable project skills and use TDD when the task calls for it."],
  "test-engineer": ["build", "Author or run scoped behavior tests. Keep application edits with Builder.", "Use the project test runner or Playwright when the task calls for it."],
  "code-reviewer": ["review", "Independently review the diff and verification evidence. Return actionable findings with paths and lines."],
  "security-reviewer": ["review", "Perform a defensive source review and report hardening recommendations."],
  "build-helper": ["build", "Diagnose and repair a scoped build-tool failure.", "Use build-debug when available."],
  "npm-helper": ["build", "Diagnose a scoped Node or dependency failure.", "Use npm-debug when available."],
  "ci-helper": ["build", "Diagnose a scoped CI failure from its configuration and logs.", "Use github-actions-cicd when available."],
  "multimodal-reviewer": ["visual", "Inspect supplied visual evidence. Require an image-capable target for image inputs.", "Use Playwright evidence or relevant visual-review skills when available."],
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
  return modes[role]?.label ?? ({"ci-helper":"CI Helper","npm-helper":"npm Helper"})[role] ?? role.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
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
    build: "builder", code: "builder", hephaestus: "builder", "developer-fixer": "builder",
    plan: "planner", prometheus: "planner", sisyphus: "orchestrator", atlas: "orchestrator",
    "orchestrator-quick": "quick", explore: "explorer", momus: "plan-reviewer", metis: "plan-consultant",
  };
  const modelRole = Object.hasOwn(aliases, agent) ? aliases[agent] : agent;
  return roleFromTitle(thread?.title)
    ?? (Object.hasOwn(roles, modelRole) ? modelRole : thread?.interactionMode === "plan" ? "planner" : "orchestrator");
}

function optionValues(model, id) {
  const descriptor = (model.capabilities?.optionDescriptors ?? model.options ?? []).find((option) => option.id === id);
  return descriptor?.values ?? descriptor?.options?.map((option) => option.id)
    ?? (descriptor?.type === "boolean" ? [false, true] : []);
}

function matchesTarget(target, catalog, child) {
  const provider = catalog.find((item) => (item.instanceId ?? item.providerInstanceId) === target.instanceId);
  if (!provider || provider.enabled === false || (child && provider.canRunChildTask === false)) return false;
  const model = provider.models?.find((item) => (item.id ?? item.slug) === target.model);
  return Boolean(model && Object.entries(target.options).every(([id, value]) => optionValues(model, id).includes(value)));
}

function candidatesFor(preset, role, catalog, child = true) {
  const lane = roles[role]?.[0];
  return (preset.lanes[lane] ?? []).filter((target) => matchesTarget(target, catalog, child));
}

function targetLabel(target) {
  return `${target.model} · ${Object.values(target.options).join(" · ")}`;
}

const turnStart = "T3 Orchestrator turn policy\n";
const turnEnd = "\nEnd T3 Orchestrator policy\n\n";

function originalPrompt(prompt) {
  const end = prompt.indexOf(turnEnd);
  return prompt.startsWith(turnStart) && end !== -1 ? prompt.slice(end + turnEnd.length) : prompt;
}

function prepareTurn(role, presetId, catalog, prompt, availablePresets = presets) {
  if (!Object.hasOwn(roles, role) || !Object.hasOwn(availablePresets, presetId)) {
    throw new Error("Choose a role and preset.");
  }
  const preset = availablePresets[presetId];
  const interaction = modes[role]?.interaction ?? (writeRoles.has(role) ? "default" : "plan");
  const task = originalPrompt(prompt);
  if (!task.trim()) throw new Error("Enter a task in the composer first.");
  const [parent] = candidatesFor(preset, role, catalog, false);
  if (!parent) throw new Error(`The provider catalog has no exact target for ${roleLabel(role)} in ${preset.label}.`);

  const [, brief, skills] = roles[role];
  const instructions = [`Role: ${roleLabel(role)}. Preset: ${preset.label}.`, brief];
  if (skills) instructions.push(skills);
  if (interaction === "plan") instructions.push("Keep source files read-only.");
  if (role === "planner") instructions.push("Stop after presenting the plan.");
  if (role === "builder") instructions.push("Implement directly. Use repository tools and applicable skills.");
  if (role === "orchestrator" || role === "quick" || role === "planner") {
    instructions.push(
      "If delegation is authorized, use T3 native delegate_task with the target JSON below. Set the child title to the exact role label in square brackets followed by a short task name, for example '[Librarian] Check the SDK migration'. Pass one bounded brief with approved scope and expected output. Children must not delegate again.",
      "Recheck the T3 capability catalog for child dispatch and obey existing approvals and tool permissions. Use the first eligible listed target. Try a listed fallback only when the first target was rejected before any work started. Resolve an accepted or ambiguous launch before retrying. Never substitute Auto effort.",
    );
    const chains = new Map();
    for (const specialist of participantRoles) {
      if (role === "quick" && !quickRoles.has(specialist)) continue;
      if (role === "planner" && !planRoles.has(specialist)) continue;
      const targets = candidatesFor(preset, specialist, catalog).map(({ instanceId, model, options }) => ({
        providerInstanceId: instanceId, model, options,
      }));
      if (!targets.length) continue;
      const [lane, brief, skills] = roles[specialist];
      chains.set(lane, targets);
      const scope = writeRoles.has(specialist) ? "Write only within approved scope." : "Read-only.";
      instructions.push(`${specialist} [${roleLabel(specialist)}] (${lane}): ${scope} ${brief}${skills ? ` ${skills}` : ""}`);
    }
    instructions.push(`Ordered target chains by lane: ${JSON.stringify(Object.fromEntries(chains))}`);
  }

  return { parent, interaction, prompt: turnStart + instructions.join("\n") + turnEnd + task };
}
