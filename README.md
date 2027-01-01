<h1 align="center">T3 Orchestrator</h1>

<p align="center">Choose how a T3 thread and its delegated tasks use models.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#feature-tour">Feature tour</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

T3 Orchestrator adds **Role** and **Preset** beside Attach in T3 Code Extensions. Pick what the thread should do, then choose a preset to set its provider, model, effort, and fallback order.

## Install

Already have **T3 Code Extensions (T3EX)** targeting T3 Code 0.1.17 or 0.1.18? Start here. Otherwise, [install T3EX first](#install-t3-code-extensions). Named presets and Android routing require the hook for your backend build.

> [!IMPORTANT]
> **Disable Model Advisor and remove its routing instructions before enabling Orchestrator.** Both extensions can steer the same routing decisions.

1. Open **Settings → Extensions → Browse**.
2. Find **T3 Orchestrator** in Community and select **Install**. You can also add this repository by its URL.
3. Open **T3 Orchestrator → Settings** and choose **Install hook and restart** to enforce presets for delegated tasks.
4. Review the backup and restart in the external installer, then type `YES`. Reopen your thread when T3EX returns.
5. To make Claude or Codex threads act as Orchestrator when that role is selected, choose **Install** under **Orchestrator role hook** in Settings. See [the role hook](docs/usage.md#orchestrator-role-hook).

For a manual install, download `t3-orchestrator-0.18.1.zip` from [Releases](https://github.com/Stranger65536/t3-orchestrator/releases). Use **Browse → Upload ZIP**, then follow the same hook setup.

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

[Composer](#choose-a-role-and-preset) · [Manage presets](#add-edit-or-remove-a-preset) · [Model and effort](#choose-a-model-and-effort) · [Configure fallbacks](#configure-fallbacks) · [Recovery](#fall-back-and-recover) · [Subagents](#inspect-delegated-routes) · [Android](#switch-from-android) · [Hook](#manage-the-hook)

The desktop demos show the extension’s own controls running with example data. The fallback and installer clips use simulated states.

### Choose a role and preset

Pair **Build**, **Plan**, **Quick**, **Orchestrator**, or a specialist role with a preset.

| Built-in preset | Routes through |
| --- | --- |
| Claude | Claude |
| Codex | Codex |
| Claude ➔ Codex | Both providers, in the configured order |
| DeepSeek (OpenCode) | OpenCode |
| DeepSeek (Pi) | Pi |
| Antigravity | Antigravity |

**Default** uses the model selected in T3. Changing the model manually returns the thread to Default and shows how to restore the previous preset.

![Choose Build, select Claude ➔ Codex, and see Sonnet 5.6 resolve at Medium effort.](docs/media/composer.webp)

**Available roles**

- **Thread roles** — Orchestrator, Plan, Build, Quick
- **Planning and research** — Plan Consultant, Plan Reviewer, Oracle, Explorer, Librarian, Profiler, Plan Writer
- **Implementation and review** — Test Engineer, Code Reviewer, Security Reviewer, Build Helper, npm Helper, CI Helper, Multimodal Reviewer
- **Coaching** — Comprehension Coach

### Add, edit, or remove a preset

In **Orchestrator Settings**, choose **Add preset**. Use the pencil and trash icons in the preset header to edit or remove it.

**Save preset** updates threads using it. **Cancel** discards the draft. Removing a preset resets those threads to Default.

Create a temporary **Claude release review** preset, assign Fable to code review, and remove the preset when the release is done.

![Create and save Claude release review, edit its Review lane to use Claude Fable 5.2, then remove the preset.](docs/media/preset-crud.webp)

### Choose a model and effort

While editing a preset, choose a provider, then search its models. The selected model determines the available **Effort** and **Variants**. Drag the effort bar or select a level.

The picker discovers enabled providers from the selected T3 environment, including Pi. Models without a reasoning control can still be used in presets.

In a picker, use the arrow keys to move, Enter to select, and Escape to close.

Give the hardest planning work to **Claude Fable 5.2**. For implementation, choose **Claude Opus 5.5**, drag the effort bar to **Max**, and select **Fast**. The available options come from the connected provider’s model catalog.

![Edit the Claude preset to use Fable 5.2 for planning and reasoning, then select Opus 5.5 with Max effort and Fast mode for implementation.](docs/media/preset-editor.webp)

### Configure fallbacks

In **Claude ➔ Codex**, keep Sonnet as the primary implementation model and replace the old Luna backup with Sol. Use **+** to add a fallback, set Sol to **High** effort and **Fast** mode, move it above Luna, then remove Luna and save.

![Add GPT-6.2-Sol as a Codex fallback for implementation, set High effort and Fast mode, move it above GPT-6-Luna, and remove the Luna fallback.](docs/media/fallback-editor.webp)

### Fall back and recover

The resolver checks targets in order. The composer shows the selected model and its&nbsp;effort.

A quota, availability, or access rejection can trigger fallback before the run&nbsp;starts.

After a confirmed usage-limit failure, the hook can resume on an eligible target using a context&nbsp;handoff.

Pending questions, queued or active runs, and snoozed threads prevent automatic continuation. When a higher-priority target recovers, a later turn can use it.

![A simulated usage limit switches the composer to Codex Fallback. When the limit expires, the original model returns.](docs/media/fallback.webp)

### Inspect delegated routes

Start the title of a T3 delegated task with the exact role in brackets, such as `[Librarian] Check the SDK migration`. The hook applies that role’s route from the active preset. When a named preset is active, Pi, OpenCode, and Antigravity/ACP sessions are steered to `delegate_task`, and Pi/OpenCode native subagent tools are blocked so they cannot bypass the preset. Under **Default**, provider-native subagents use their provider’s configuration.

The Subagents panel shows the role and model. Enable effort display separately for sessions and subagents. The label appears when T3 or the provider recorded effort.

![Toggle effort display separately for session details and subagent details in Orchestrator Settings.](docs/media/delegation.webp)

### Switch from Android

Connect Android to a T3EX environment with the current hook. Open the thread on desktop once after upgrading so its selections and custom presets sync.

In the connected thread, type `/t3-orchestrator` and send one command by itself.

- `/t3-orchestrator-mode` opens the role picker.
- `/t3-orchestrator-preset` opens the preset picker.

The question shows the current setup and offers **Cancel**. Changes apply to the next ordinary turn.

Routing notices show the selection at the start and upon successful&nbsp;completion.

### Manage the hook

The installer verifies the backend archive and stages the change. It saves a backup and restarts T3EX.

Use **Sync preset** if Settings reports a mismatch. **Restore stock archive** requires a verified backup.

Restoring the archive preserves the installed extension and your saved&nbsp;presets.

![The hook settings show simulated install progress and then offer Restore stock archive.](docs/media/hook.webp)

## Troubleshooting

- **Resolver update required.** Choose **Install hook and restart** in Settings.
- **Unsupported archive.** Check the T3EX and T3 Code versions. The installer only patches recognized backends.
- **No exact target.** Check provider access, model availability, and the configured effort and variant.
- **Android command missing.** Reconnect to the updated environment and open the thread on desktop once.
- **Effort missing.** Older entries may have a model with no recorded effort.
- **Installer failed.** Read the current step and the terminal output. Keep the backup and its receipt together.

## Project links

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Publishing](docs/publishing.md) · [MIT license](LICENSE) · [Bundled T3EX notice](tools/t3ex/LICENSE)
