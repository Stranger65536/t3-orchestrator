<p align="center">
  <img src="docs/media/logo.png" alt="" width="88" height="88">
</p>

<h1 align="center">T3 Orchestrator</h1>

<p align="center">Choose how a T3 thread and its delegated tasks use models.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#feature-tour">Feature tour</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

T3 Orchestrator adds **Role** and **Preset** beside Attach in T3 Code Extensions. Pick what the thread should do, then choose a preset to set its provider, model, effort, and fallback order.

![T3EX composer in a reenactment, with Build and Claude + Codex selected and Sonnet 5.6 at Medium effort](docs/media/composer.png)

## Install

Already have **T3 Code Extensions (T3EX)** targeting T3 Code 0.1.17? Start here. Otherwise, [install T3EX first](#install-t3-code-extensions).

> [!IMPORTANT]
> **Disable Model Advisor and remove its routing instructions before enabling Orchestrator.** Both extensions can steer the same routing decisions.

1. Open **Settings → Extensions → Browse**.
2. Find **T3 Orchestrator** in Community and select **Install**. You can also add this repository by its URL.
3. Open **T3 Orchestrator → Settings** and choose **Install hook and restart** to enforce presets for delegated tasks.
4. Review the backup and restart in the external installer, then type `YES`. Reopen your thread when T3EX returns.

For a manual install, download `t3-orchestrator-0.17.3.zip` from [Releases](https://github.com/Stranger65536/t3-orchestrator/releases). Use **Browse → Upload ZIP**, then follow the same hook setup.

### Install T3 Code Extensions

Install [T3 Code (Beta) 0.1.17](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17), Git, and Node.js&nbsp;22+.

> [!NOTE]
> **Orchestrator was tested in non-isolated mode.** T3EX shares the T3 data directory with the official app in this mode. Quit the official app before installing, and run one app at a time.

Use PowerShell on Windows or a terminal on Linux and macOS.

```text
git clone --branch v0.14.1 https://github.com/ZiHao256/t3code-extensions.git
cd t3code-extensions
node install.cjs install
node install.cjs status
```

- **Windows x64.** Open **T3 Code Extensions** from Start. For a nonstandard T3 Code install, pass its folder as the last argument to `node install.cjs install`.
- **Linux x64 or arm64.** Run as your desktop user. If needed, pass the matching official `.deb` or `.AppImage` as the last argument. Ubuntu may prompt to set up AppArmor. Open **T3 Code Extensions** from the applications menu.
- **macOS.** Put the official app in `/Applications` before installing. Open `~/Applications/T3 Code Extensions.app`.

See the [T3EX English installation guide](https://github.com/ZiHao256/t3code-extensions/blob/v0.14.1/docs/install.en.md) for host-specific help.

## Feature tour

[Composer](#choose-a-role-and-preset) · [Preset editor](#edit-a-model-preset) · [Fallback](#fall-back-and-recover) · [Subagents](#inspect-delegated-routes) · [Android](#switch-from-android) · [Hook](#manage-the-hook)

Each demo opens here. The stills and instructions show the outcome without motion. The demos are UI reenactments using example data.

### Choose a role and preset

Pair **Build**, **Plan**, **Quick**, **Orchestrator**, or a specialist role with a preset.

| Built-in preset | Routes through |
| --- | --- |
| Claude only | Claude |
| Codex only | Codex |
| Claude + Codex | Both providers, in the configured order |
| DeepSeek 1214 via OpenCode | OpenCode |

**Default** uses the model selected in T3. Changing the model manually returns the thread to Default and shows how to restore the previous preset.

<details>
<summary>Browse all 19 roles</summary>

- **Thread roles** — Orchestrator, Plan, Build, Quick
- **Planning and research** — Plan Consultant, Plan Reviewer, Oracle, Explorer, Librarian, Profiler, Plan Writer
- **Implementation and review** — Test Engineer, Code Reviewer, Security Reviewer, Build Helper, npm Helper, CI Helper, Multimodal Reviewer
- **Coaching** — Comprehension Coach

</details>

<details>
<summary>Watch role and preset selection</summary>

<img src="docs/media/composer.webp" alt="The role menu selects Build, then the preset menu selects Claude plus Codex and the composer shows Sonnet 5.6 at Medium effort." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/composer.gif).

</details>

### Edit a model preset

In **Orchestrator Settings**, choose **Add preset** or edit an existing preset.

Pick a provider, search its models, and set **Effort** and **Variants**. Use **Order** to change the fallback&nbsp;sequence.

**Save preset** updates threads using it. **Cancel** discards the draft. Removing a preset resets those threads to Default.

In a picker, use the arrow keys to move, Enter to select, and Escape to&nbsp;close.

![Reenacted preset editor showing provider, model, effort, variant, and ordered targets](docs/media/preset-editor.png)

<details>
<summary>Watch model search and fallback ordering</summary>

<img src="docs/media/preset-editor.webp" alt="A model search finds Astra and a fallback target moves up while retaining its effort and variant." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/preset-editor.gif).

</details>

### Fall back and recover

The resolver checks targets in order. The composer shows the selected model and its&nbsp;effort.

A quota, availability, or access rejection can trigger fallback before the run&nbsp;starts.

After a confirmed usage-limit failure, the hook can resume on an eligible target using a context&nbsp;handoff.

Pending questions, queued or active runs, and snoozed threads prevent automatic continuation. When a higher-priority target recovers, a later turn can use it.

![Reenactment of a Claude usage-limit failure followed by a Codex fallback and a completed context handoff](docs/media/fallback.png)

<details>
<summary>Watch the quota handoff and recovery sequence</summary>

<img src="docs/media/fallback.webp" alt="Sonnet hits a usage limit. Sol continues after a completed context handoff, and Claude can serve a later turn." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/fallback.gif).

</details>

### Inspect delegated routes

Start the title of a T3 delegated task with the exact role in brackets, such as `[Librarian] Check the SDK migration`. The hook applies that role’s route from the active preset. Provider-native subagents use their provider’s configuration.

The Subagents panel shows the role and model. Enable effort display separately for sessions and subagents. The label appears when T3 or the provider recorded effort.

![Reenacted Subagents panel showing a Librarian task, its model, and its recorded effort](docs/media/delegation.png)

<details>
<summary>Watch subagent route inspection</summary>

<img src="docs/media/delegation.webp" alt="Enabling subagent effort adds Medium beside the Librarian's model, and the completed task opens its details." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/delegation.gif).

</details>

### Switch from Android

Connect Android to a T3EX environment with the current hook. Open the thread on desktop once after upgrading so its selections and custom presets sync.

In the connected thread, type `/t3-orchestrator` and send one command by itself.

- `/t3-orchestrator-mode` opens the role picker.
- `/t3-orchestrator-preset` opens the preset picker.

The question shows the current setup and offers **Cancel**. Changes apply to the next ordinary turn.

Routing notices show the selection at the start and upon successful&nbsp;completion.

![Android reenactment showing the current Codex only preset, Claude plus Codex, and Cancel](docs/media/android.png)

<details>
<summary>Watch the Android preset question</summary>

<img src="docs/media/android.webp" alt="The Android preset command opens a question with the current preset and Cancel. Selecting Claude plus Codex changes the next ordinary turn." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/android.gif).

</details>

### Manage the hook

The installer verifies the backend archive and stages the change. It saves a backup and restarts T3EX.

Use **Sync preset** if Settings reports a mismatch. **Restore stock archive** requires a verified backup.

Restoring the archive preserves the installed extension and your saved&nbsp;presets.

![Reenacted hook settings with verified enforcement and the Restore stock archive action](docs/media/hook.png)

<details>
<summary>Watch hook confirmation, restart, and verification</summary>

<img src="docs/media/hook.webp" alt="The external installer waits for YES, stages the hook, saves a backup, restarts T3EX, and returns to verified preset enforcement." width="768" height="480" loading="lazy">

[Open the GIF version](docs/media/hook.gif).

</details>

## Troubleshooting

- **Resolver update required.** Choose **Install hook and restart** in Settings.
- **Unsupported archive.** Check the T3EX and T3 Code versions. The installer only patches recognized backends.
- **No exact target.** Check provider access, model availability, and the configured effort and variant.
- **Android command missing.** Reconnect to the updated environment and open the thread on desktop once.
- **Effort missing.** Older entries may have a model with no recorded effort.
- **Installer failed.** Read the current step and the terminal output. Keep the backup and its receipt together.

## Project links

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Publishing](docs/publishing.md) · [MIT license](LICENSE) · [Bundled T3EX notice](tools/t3ex/LICENSE)
