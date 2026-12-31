# Effort labels and the Orchestrator role hook

Approved in chat on 2026-12-31.

## Effort labels

- Never identify T3 components by minified name. Match them by the props they receive.
- Subagent rows also resolve effort from the child thread: `data-subagent-panel-row` is the child thread id for
  delegated tasks. This works without React internals.

## Role hook (Claude and Codex)

One Node script, installed in the plugin data folder, run by the provider's own hooks. It finds its thread through
`T3CODE_THREAD_ID` and reads the saved route record. Any error or missing data means it stays silent: it must never
break a session.

| Event | Behaviour when the saved role is Orchestrator |
| --- | --- |
| SessionStart (start, resume, compaction, clear) | Add the Orchestrator rules |
| UserPromptSubmit | Add or withdraw the rules only when the role changed |
| PreToolUse on the native subagent tool | Deny, only with a named preset. Claude `web-fetch` stays allowed |

Delegated child threads have their own id and record, so they do not inherit the rules.

## Settings

A card lists the same providers as the preset editor. Each shows one state: installed, needs repair, not installed,
invalid configuration, custom folder, or not supported. Actions: Install, Repair, Uninstall.

- Installed means the script and the hook entries match this plugin version exactly.
- Writes keep all unrelated settings and hooks, back the file up once, and replace it atomically.
- An unreadable configuration file is never overwritten.
- Codex runs new hooks only after the user approves them in `/hooks`; the card says so until an approval is recorded.
- A provider instance with its own home folder is not managed.
