// T3 Orchestrator role hook for Claude Code and Codex.
// Argument: the t3x-server folder. It must never break a session: any problem means no output.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const nativeSubagentTools = new Set(["Agent", "Task", "spawn_agent"]);

function savedRecord(server) {
  const threadId = process.env.T3CODE_THREAD_ID;
  if (!threadId) return null;
  const environmentId = fs.readFileSync(path.join(server, "..", "environment-id"), "utf8").trim();
  const name = hash(JSON.stringify([environmentId, threadId])) + ".json";
  try {
    return read(path.join(server, "delegation-policy", name));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function rules(record) {
  const roles = Object.entries(record.isDefault ? {} : record.roles ?? {})
    .filter(([name, targets]) => targets.length && name !== "Orchestrator" && name !== "Quick")
    .map(([name]) => "[" + name + "]");
  return [
    "Your T3 Orchestrator role is Orchestrator. These rules are mandatory until you are told the role changed.",
    "1. Coordinate; do not implement. Delegate implementation, broad investigation and review with the T3 " +
      "`delegate_task` tool. Do only trivial lookups and one-line fixes yourself.",
    "2. Start every delegated task title with the exact role in square brackets." +
      (roles.length ? " Configured roles: " + roles.join(", ") + "." : " For example [Build] or [Code Reviewer]."),
    "3. Do not use your provider's native subagent tool; it skips the preset's model and effort routing.",
    "4. Give each task its scope, acceptance criteria and how to verify it. Check the result before you report it.",
    "5. If `delegate_task` is unavailable, tell the user instead of doing the delegated work yourself.",
    "An explicit instruction from the user overrides these rules.",
  ].join("\n");
}

const withdrawn = "Your T3 Orchestrator role is no longer Orchestrator. Stop applying the Orchestrator rules.";

function main(server, input) {
  const event = input.hook_event_name;
  const record = savedRecord(server);
  const active = record?.selection?.role === "orchestrator";

  if (event === "PreToolUse") {
    if (!active || record.isDefault || !nativeSubagentTools.has(input.tool_name)) return null;
    // Claude's web-fetch agent stands in for a fetch tool rather than delegating work.
    if (input.tool_input?.subagent_type === "web-fetch") return null;
    return {
      permissionDecision: "deny",
      permissionDecisionReason:
        "This thread's role is Orchestrator with a named preset. Use the T3 delegate_task tool with a " +
        "[Role] title prefix so the preset chooses the model and effort.",
    };
  }
  if (event !== "SessionStart" && event !== "UserPromptSubmit") return null;

  const folder = path.join(server, "role-hook-state");
  const marker = path.join(folder, hash(String(input.session_id)));
  const told = fs.existsSync(marker);
  if (active) {
    // Session start repeats the rules on purpose: compaction may have dropped them.
    if (event === "UserPromptSubmit" && told) return null;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(marker, "");
    return { additionalContext: rules(record) };
  }
  if (!told) return null;
  fs.rmSync(marker, { force: true });
  return { additionalContext: withdrawn };
}

let text = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (text += chunk));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(text);
    const output = main(process.argv[2], input);
    if (output)
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: input.hook_event_name, ...output } })
      );
  } catch {
    // Stay silent.
  }
});
