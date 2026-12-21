# T3 Orchestrator

A T3 Code Extensions (T3EX) plugin for selecting a role and model preset per thread. This release targets the **T3 Code 0.1.17** composer used by T3EX.

## Install

In stock T3EX, open **Settings → Extensions → Browse → Upload ZIP** and choose `dist/t3-orchestrator-0.16.1.zip`. Approve UI, T3 internals and background access. The ZIP includes the extension background module and the in-place patch for recognized T3EX 0.1.17 backends on Windows x64, Linux x64 or arm64, and macOS. The archive must match a supported fingerprint. If upgrading from 0.8, quit the companion and start stock T3EX first. The composer integration depends on the asset names and command interface in T3 Code 0.1.17.

## Android

Connect the T3 Android app to the environment running T3EX. Update the hook in **Orchestrator Settings** after installing this release. Open an existing desktop thread once to sync its saved role and custom presets. The server can then answer pickers while the desktop is showing another thread.

Type `/t3-orchestrator` in the Android composer and pick a command from the menu. You can also type the full command. Send it by itself, without attachments.

| Command | Opens |
|---|---|
| `/t3-orchestrator-mode` | All 19 roles, including Orchestrator, Plan, Build and Quick |
| `/t3-orchestrator-preset` | Default and the current presets from Settings |

The T3 question shows both current selections and marks the active option with ✓. Choose **Cancel** to leave everything unchanged. The commands and their answers use no model turn. If the choices changed while the question was open, cancel and reopen it.

A selection applies to the next ordinary mobile turn. Named presets resolve the role against the live project providers and use the first available configured target. Default keeps the model selected in T3. Switching providers can change the provider session. Desktop picks up changes on focus, before sending and within five seconds while visible. The hook handles commands on desktop too.

A system notice shows the mode and preset when a mobile run is created and again on successful completion. These notices are visible in the shared conversation. The hook leaves prompts, reasoning and assistant text alone. The end notice uses an in-memory snapshot of the last 1,024 mobile runs and can be absent after a server restart. Other slash commands, continuations and steering an active run keep T3's native behavior.

## Send a message

Select a role and preset next to Attach. A named preset updates the native composer model, effort and variants for that role. **Default** keeps your model. Selecting a different model manually returns the thread to Default. Send normally. T3 applies the model to the session on send. Provider changes can require confirmation. Other slash commands, idle compaction and manual continuation bypass the send hook.

Roles select a model group and native plan or default interaction mode. Stock T3EX has no private channel for specialist instructions. The extension leaves messages and attachments untouched. Choosing or reopening a named preset synchronizes its role chains to the local T3EX backend. On reopen, an existing backend policy can recover a missing matching local preset. Selecting Default explicitly clears that policy. T3 delegate_task requires a configured [Role] prefix and replaces requested model options with the preset route. Provider-native subagents are outside T3’s dispatcher.

| Preset | Orchestrator and Quick | Builder and Test Engineer | Plan, Oracle, and review | Explorer | Librarian |
|---|---|---|---|---|---|
| Claude only | Sonnet 5.5 medium | Sonnet 5.5 medium | Opus 5.5 high | Haiku 5.5 low | Haiku 5.5 medium |
| Codex only | Sol 6.2 Fast medium | Sol 6.2 Fast high | Astra 6.3 high | Luna 6 Fast low | Luna 6 Fast medium |
| DeepSeek 1214 via OpenCode | DeepSeek high | DeepSeek max | DeepSeek max | DeepSeek high | DeepSeek high |
| Claude + Codex | Sonnet medium → Sol Fast medium | Sonnet medium → Sol Fast high | Opus high → Astra high | Luna Fast low → Haiku low | Luna Fast medium → Haiku medium |

Open **Settings → Extensions → T3 Orchestrator → Settings** and expand a preset to preview its assignments. Presets start expanded. Select any cell to start editing, then save or cancel the changes. Choose **Edit preset**, then click a model to open the searchable picker. Model lists only the selected provider’s models. Effort includes OpenCode reasoning variants. Compatible choices carry over when switching models. Use ↑ and ↓ to navigate search results or press Enter to select the first match. Click an effort level or drag the rail. With an effort button focused, use ↑, ↓, Home or End to change levels. Escape closes the picker and returns focus to the model button. In Edit, use **+** on any row to insert a fallback below it. Configure each indented row independently. Use the arrows to reorder, including promoting a fallback to primary, or × to remove a row. Each role group accepts up to 32 rows. Different efforts and variants can fall back independently. A model or provider quota still blocks every matching row. Save to apply across threads. Removing a preset resets its saved threads to Default and clears their policies. Default is a reserved name.

Open **Subagent preset enforcement** in extension settings. If the hook is missing on a supported local installation, select **Install hook and restart**. The installer opens in PowerShell on Windows or a terminal on Linux and macOS. It lists the archive, backup, executable, working directory, and planned steps before asking you to type `YES`. Finish active work before confirming. The installer verifies the staged archive, waits for T3EX and its backend to exit, and replaces the archive. It relaunches T3EX with the captured executable, arguments, working directory, and environment. The prior archive remains available for rollback. On macOS the installer also updates the archive integrity metadata and verifies the re-signed bundle.

**Restore stock archive** is available when a verified pre-hook backup is present. It shows the restore source and the new backup path, then restores the pre-hook T3EX archive through the same external installer. The extension and saved presets remain installed.

**Fix routing** synchronizes the open thread’s preset when the hook is already installed. Remote threads and unsupported host builds need a backend with the hook built in.

## Availability and recovery

The first available exact match wins. Exhausted usage windows respect model and provider scope. The composer switches to the best available target as usage or availability changes and when a quota resets. A turn already accepted by a provider stays with that provider. A rejected model without a reset time is reconsidered after one minute for usage limits or five minutes for model availability or access. Rejection timers live in the mounted thread. The inline status line shows the resolved preset model, explicit effort and variant when available, and whether the primary route is unavailable.

Automatic resubmission requires an explicit pre-acceptance rejection with no run ID and a recognized quota, availability or model-access code. Accepted or uncertain sends are never replayed. A later usage error can affect the next turn. Content and safety refusals do not trigger retries.

Two switches in extension settings control effort labels in session and subagent details. Both start enabled. Subagent details show explicit effort from the launch record or matching child thread. Entries without recorded effort show the model alone. Provider-native subagents depend on the provider adapter to report effort.

The active thread shows its role next to its title. The Subagents panel recognizes role prefixes such as `[Librarian]` on child titles.

## Verify and package

Node 22 or later runs the tests and builds the unpacked extension. The release command also requires Python 3.9 or later and a pre-hook T3EX 0.1.17 archive.

```powershell
npm test
node tools/build-package.cjs
npm run release -- "C:\path\to\verified-pre-hook.backup"
```

The release command gates ZIP creation on the test suite, stock fingerprint, four resolver upgrade paths and both generated server modules. The clean build uses pinned T3EX source regions and ASAR helpers in tools/t3ex, without inspecting local installations. To update the pins, verify the source regions and output hash against the target archives. Tag the release commit with an annotated version matching plugin.json.

Named sends require a verified compatible backend and a matching policy. After upgrading, open Orchestrator Settings to install any required resolver update. Backups created from 0.14.0 onward have a sibling receipt containing the full archive digest. Keep it with the backup. Historical backups without receipts use a comparison of packed entries.

The platform matrix exercises the offline archive workers and package checks. Desktop relaunch and macOS bundle signing require separate native checks.
