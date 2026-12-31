# Roles, presets, and delegated tasks

[Back to T3 Orchestrator](../README.md)

## Roles and presets

The desktop controls sit next to Attach. The current role also appears next to the thread title. A role selects a route group and the appropriate native interaction mode. A named preset selects the model, effort, variant, and fallbacks for that role. **Default** uses T3's selected model. A manual model change returns the thread to Default and clears its named delegation policy.

The 19 roles are **Orchestrator, Plan, Build, Quick, Plan Consultant, Plan Reviewer, Oracle, Explorer, Librarian, Test Engineer, Code Reviewer, Security Reviewer, Build Helper, npm Helper, CI Helper, Multimodal Reviewer, Profiler, Plan Writer,** and **Comprehension Coach**. Plan uses T3's native plan interaction mode. Other specialist roles use plan or default interaction according to their task.

| Preset | Orchestration | Implementation | Planning and review | Repository lookup | Documentation |
|---|---|---|---|---|---|
| Claude | Sonnet 5.6 Medium | Sonnet 5.6 Medium | Opus 5.6 High | Haiku 5.5 Low | Haiku 5.5 Medium |
| Codex | Sol 6.2 Fast Medium | Sol 6.2 Fast High | Astra 6.3 High | Luna 6 Fast Low | Luna 6 Fast Medium |
| DeepSeek (OpenCode) | DeepSeek High | DeepSeek Max | DeepSeek Max | DeepSeek High | DeepSeek High |
| DeepSeek (Pi) | DeepSeek High (Pi) | DeepSeek Max (Pi) | DeepSeek Max (Pi) | DeepSeek High (Pi) | DeepSeek High (Pi) |
| Antigravity | Neon High → Carbon High | Helium High → Hydrogen High | Neon Extra → Carbon High for planning, Carbon High → Opus 5.5 Max for review | Helium Low → Hydrogen Low | Hydrogen Medium → Helium Medium |
| Claude ➔ Codex | Sonnet 5.6 Medium → Sol Fast Medium | Sonnet Medium → Sol Fast High | Opus 5.6 High → Astra High | Luna Fast Low → Haiku Low | Luna Fast Medium → Haiku Medium |

These are shipped defaults. On upgrade, unchanged built-in Claude presets adopt the 5.6 targets. Edited presets keep their saved model choices. A role group may have no configured target in a preset. In that case routing stops with an explanation.

The Antigravity preset uses direct model variants with effort in the model ID. Quick uses Helium Medium → Hydrogen Medium, and visual review uses Neon High → Carbon High. Availability depends on the connected account’s catalog. Image-based reviews require a target that accepts the supplied inputs. Upgrading replaces the previous stock Antigravity routes and preserves edited routes. [Antigravity model guide](https://antigravity.google/docs/models/)

## Edit a preset

Open **Settings → Extensions → T3 Orchestrator → Settings**. Presets start expanded and can be collapsed. Choose an environment to inspect its available providers. Use **Add preset** or the edit button in a preset header.

- **Provider** lists available providers. **Model** searches models within the chosen provider.
- **Effort** and **Variants** take their choices from the model. For OpenCode, reasoning variants appear under Effort. Fast appears in Variants when the model supports it.
- **Order** lets you add a fallback, move a row, or remove it. Each group supports up to 32 rows. Each row has its own provider, model and options.
- Use **Save preset** to apply your changes across threads or **Cancel** to discard the draft. Removing a preset resets saved threads using it to Default and clears their policies. Default is reserved.
- In the model picker, use the arrow keys to move through results and Enter to select. On a focused effort button, arrows and Home or End change levels. Escape closes the picker and restores focus.

## Fallback and recovery

The resolver checks the configured targets in order. Project provider availability, model access, and scoped usage limits can move selection down the chain. The composer status names a fallback when selected. A later turn can return to a higher-priority target when it recovers.

On desktop, automatic resubmission requires an explicit pre-acceptance quota, availability or access rejection with no run ID. When an accepted run ends with a confirmed usage-limit error, the backend hook can continue it with the next eligible model in the active named preset. The continuation uses T3's context handoff and skips targets already passed in the chain. A pending question, another queued or active run, or a snoozed thread prevents automatic continuation. When the preset has no eligible fallback, T3's normal recovery settings apply.

On each desktop usage update from T3, Orchestrator rechecks the preset order. A fresh usage reading for the affected model can clear a quota cooldown before the reported reset. If no updated reading arrives, Orchestrator rechecks within one minute and continues respecting any usage window T3 still reports as full.

Content and safety refusals do not trigger fallback. The desktop hook reconsiders a rejected target after its reset time, or after one minute for a usage limit and five minutes for model availability or access when no reset time is reported. Rejection timers are scoped to the mounted thread. Mobile resolves the next ordinary turn against the live provider catalog.

A provider change can require confirmation on desktop and may replace the active provider session. Desktop continuations, idle compaction and unrelated slash commands keep T3's native behavior.

## Delegated tasks

The compatible hook enforces named presets for delegated tasks. Use the exact role label in square brackets at the start of the child title, for example `[Librarian] Check the pinned SDK API`. The dispatcher resolves the task from the selected preset and rejects missing or unconfigured routes. When a named preset is active, the hook switches Pi, OpenCode (v1 and v2), and Antigravity/ACP sessions to delegate-only orchestration instructions and blocks Pi's native `subagent` tool and OpenCode's native `subagent`/`task` tools so children cannot bypass the preset route. Under **Default**, provider-native children keep their provider's own configuration.

The Subagents panel recognizes role prefixes. Settings has independent switches for showing effort next to model names in session and subagent details. Entries without recorded effort display their model only. Orchestrator leaves the user's prompt and assistant response text intact.

Omit explicit model, provider, and effort fields when dispatching through a named preset. If an explicit target conflicts with the role's resolved route, T3 rejects the request before launching a child. To use a different model, edit the role group in Orchestrator Settings or select a different preset.

## Orchestrator role hook

Selecting the Orchestrator role picks its model. To also make Claude and Codex threads behave as Orchestrator, select **Install** for the provider under **Orchestrator role hook** in Settings. The hook needs Node.js on `PATH` and the T3EX routing hook, which saves each thread's role. Start a new session after installing.

The hook adds the rules at thread start, resume and compaction, and when the role changes. With a named preset it also blocks the native subagent tool, so delegation goes through `delegate_task`. It edits `settings.json` (Claude) or `hooks.json` (Codex), keeps your other settings and makes a one-time `.t3o.bak` backup. Codex runs it only after you approve it with `/hooks`. **Repair** appears when the installed hook does not match this plugin version. Provider instances with a custom home folder are not managed.

## Android

Connect Android to the environment running the current T3EX hook. On an existing desktop thread, open it once after upgrading to sync the selection and custom presets.

Type `/t3-orchestrator` inside the thread. Send one command by itself, without attachments.

| Command | Opens |
|---|---|
| `/t3-orchestrator-mode` | The role picker |
| `/t3-orchestrator-preset` | The preset picker |

A native question shows both current selections, marks the active option, and offers **Cancel**. Commands and answers use no provider turn. If the options change while the question is open, cancel and reopen it. A choice applies to the next ordinary mobile turn. Desktop refreshes on focus, before sending, and within five seconds while visible.

The selected mode and preset appear in shared system notices at the start and on successful completion. The final notice can be absent after a server restart because the run's selection is held in memory. Unrelated slash commands, continuations and steering an active run keep their native behavior.

The README's Android clip is an illustration. The server request and menu catalog are covered by tests, and the command suggestions were verified in desktop T3EX.
