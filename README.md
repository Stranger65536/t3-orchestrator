# T3 Orchestrator

A T3 Code Extensions (T3EX) plugin for selecting a role and model preset per thread. This release targets the **T3 Code 0.1.17** composer used by T3EX.

## Install

In stock T3EX, open **Settings → Extensions → Browse → Upload ZIP** and choose `dist/t3-orchestrator-0.10.0.zip`. Approve UI, T3 internals and background access. Use T3EX with the delegation routing hook. The ZIP includes the extension background module. If upgrading from 0.8, quit the companion and start stock T3EX first. The composer integration depends on the asset names and command interface in T3 Code 0.1.17.

## Send a message

Select a role and preset next to Attach. A named preset updates the native composer model, effort and variants for that role. **Default** keeps your model. Selecting a different model manually returns the thread to Default. Send normally. T3 applies the model to the session on send. Provider changes can require confirmation. Slash commands, idle compaction and manual continuation bypass the send hook.

Roles select a model group and native plan or default interaction mode. Stock T3EX has no private channel for specialist instructions. The extension leaves messages and attachments untouched. Before sending with a named preset, it synchronizes role chains to the local T3EX backend. T3 delegate_task requires a configured [Role] prefix and replaces requested model options with the preset route. Provider-native subagents are outside T3’s dispatcher.

| Preset | Orchestrator and Quick | Builder and Test Engineer | Plan, Oracle, and review | Explorer | Librarian |
|---|---|---|---|---|---|
| Claude only | Sonnet 5.5 medium | Sonnet 5.5 medium | Opus 5.5 high | Haiku 5.5 low | Haiku 5.5 medium |
| Codex only | Sol 6.2 Fast medium | Sol 6.2 Fast high | Astra 6.3 high | Luna 6 Fast low | Luna 6 Fast medium |
| DeepSeek 1214 via OpenCode | DeepSeek high | DeepSeek max | DeepSeek max | DeepSeek high | DeepSeek high |
| Claude + Codex | Sonnet medium → Sol Fast medium | Sonnet medium → Sol Fast high | Opus high → Astra high | Luna Fast low → Haiku low | Luna Fast medium → Haiku medium |

Open **Settings → Extensions → T3 Orchestrator → Settings** and expand a preset to preview its assignments. Presets start expanded. Select any cell to start editing, then save or cancel the changes. Choose **Edit preset**, then click a model to open the searchable picker. Model lists only the selected provider’s models. Effort includes OpenCode reasoning variants. Compatible choices carry over when switching models. Use ↑ and ↓ to navigate search results or press Enter to select the first match. Click an effort level or drag the rail. With an effort button focused, use ↑, ↓, Home or End to change levels. Escape closes the picker and returns focus to the model button. In Edit, use **+** on any row to insert a fallback below it. Configure each indented row independently. Use the arrows to reorder, including promoting a fallback to primary, or × to remove a row. Save to apply across threads.

Use **Check setup** in extension settings to compare the open thread’s preset with the backend. **Fix routing** applies the current thread preset, or clears it for Default. A host without the hook needs the updated T3EX build. Remote threads require support on the backend that runs them.

## Availability and recovery

The first available exact match wins. Exhausted usage windows respect model and provider scope. The composer switches to the best available target as usage or availability changes and when a quota resets. A turn already accepted by a provider stays with that provider. A rejected model without a reset time is reconsidered after one minute for usage limits or five minutes for model availability or access. Rejection timers live in the mounted thread. An inline notice above the input identifies a fallback or a missing route.

Automatic resubmission requires an explicit pre-acceptance rejection with no run ID and a recognized quota, availability or model-access code. Accepted or uncertain sends are never replayed. A later usage error can affect the next turn. Content and safety refusals do not trigger retries.

Two switches in extension settings control effort labels in session and subagent details. Both start enabled. Subagent details show explicit effort from the launch record or matching child thread. Entries without recorded effort show the model alone. Provider-native subagents depend on the provider adapter to report effort.

The active thread shows its role next to its title. The Subagents panel recognizes role prefixes such as `[Librarian]` on child titles.

## Verify and package

```powershell
npm test
New-Item -ItemType Directory -Force dist | Out-Null
Compress-Archive -LiteralPath @('plugin.json', 'routing.js', 'composer.js', 'menus.js', 'settings.js', 'web.js', 'styles.css', 'server.mjs') -DestinationPath 'dist/t3-orchestrator-0.10.0.zip' -Force
```

Tag each release commit with an annotated `v<version>` tag matching `plugin.json`.
