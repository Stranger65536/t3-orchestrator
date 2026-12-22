<p align="center">
  <img src="docs/media/logo.png" alt="" width="144">
</p>

<h1 align="center">T3 Orchestrator</h1>

<p align="center"><strong>Choose a role. Set a model preset. Keep the thread on its configured routes.</strong></p>

<p align="center">
  <a href="#install-t3-code-extensions">Install T3EX</a> ·
  <a href="#install">Install Orchestrator</a> ·
  <a href="#feature-tour">Feature tour</a> ·
  <a href="docs/usage.md">User guide</a> ·
  <a href="docs/publishing.md">Publishing</a>
</p>

T3 Orchestrator is an independent extension for **T3 Code Extensions (T3EX)**. It gives each thread a role and model preset. A preset defines the model, effort, variant, and ordered fallbacks for the main session and T3 delegated tasks. Use the desktop composer or switch the same thread's settings from Android.

> [!IMPORTANT]
> **Run T3 Orchestrator on its own.** We strongly recommend disabling Model Advisor and removing its agent routing instructions before enabling Orchestrator. Both can steer model, effort, and delegation choices, which can lead to conflicting routes and extra confirmations.

## Install T3 Code Extensions

T3 Orchestrator runs inside [T3 Code Extensions (T3EX)](https://github.com/ZiHao256/t3code-extensions/blob/v0.14.1/README.en.md). Install the official [T3 Code (Beta) 0.1.17](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17) for your platform first. You'll also need Git and Node.js 22 or later.

> [!NOTE]
> **Tested in non-isolated mode only.** The commands below use T3EX's shared-data mode. It shares the T3 data directory with the official app. Quit the official app before installing and run only one of the two apps at a time. Orchestrator has not been tested with `--isolated`.

Use PowerShell on Windows or a terminal on Linux or macOS. These commands pin T3EX to v0.14.1, the reference host build for Orchestrator.

```text
git clone --branch v0.14.1 https://github.com/ZiHao256/t3code-extensions.git
cd t3code-extensions
node install.cjs install
node install.cjs status
```

| Platform | Before running the installer | Open T3EX after installation |
|---|---|---|
| Windows x64 | Use the official installer. If T3 Code is outside the default install location, pass its installation directory as the final argument to `node install.cjs install`. | **T3 Code Extensions** in the Start menu |
| Linux x64 or arm64 | Run as your desktop user. If the official app is unavailable in its default location, pass the matching official `.deb` or `.AppImage` as the final argument. On Ubuntu the installer may prompt for permission to set up its AppArmor profile. | **T3 Code Extensions** in the applications menu |
| macOS | Place the official **T3 Code (Beta).app** in `/Applications` before running the commands. | `~/Applications/T3 Code Extensions.app` |

See the [upstream English installation guide](https://github.com/ZiHao256/t3code-extensions/blob/v0.14.1/docs/install.en.md) for platform details and troubleshooting.

## Install

**Requires T3EX targeting T3 Code 0.1.17** and a supported backend archive. See the [compatibility and permissions guide](docs/install.md) before applying the hook.

1. Open **Settings → Extensions → Browse** in T3EX.
2. Find **T3 Orchestrator** in Community and select **Install**, or paste `https://github.com/Stranger65536/t3-orchestrator` and select **Add**. The community entry becomes discoverable after the repository is public and GitHub indexes its topic.
3. Open **T3 Orchestrator → Settings → Install hook and restart**. Review the backup and restart details in the external installer, then type `YES`. Reopen the thread when T3EX returns.

**ZIP option.** Download `t3-orchestrator-0.17.3.zip` from [GitHub Releases](https://github.com/Stranger65536/t3-orchestrator/releases) and use **Browse → Upload ZIP**. The ZIP follows the same hook setup. Maintainers can [build it locally](docs/publishing.md).

## Feature tour

### Set the role and preset per thread

Use **Role** and **Preset** beside Attach. Choose from 19 roles and four built-in presets, or create your own. **Default** keeps your selected model, and manually choosing a different model returns the thread to Default.

![Desktop composer opens the role menu and the preset menu beside Attach](docs/media/composer.gif)

[Still frame](docs/media/composer.png) · [Roles and built-in presets](docs/usage.md#roles-and-presets)

### Build a preset with exact model options

Edit a preset in its settings table. Search the selected provider's models, adjust supported effort and variants, and add, remove, or reorder fallback rows. Preview, rename, or remove a preset from the same settings page.

![Preset editor shows a model search and an indented fallback row with its own effort and variant](docs/media/preset-editor.gif)

[Still frame](docs/media/preset-editor.png) · [Preset editor guide](docs/usage.md#edit-a-preset)

### Fall back when a provider is unavailable

The first available configured target wins. The composer shows the active model, effort, and any fallback. When the primary becomes available again, a later turn can use it. The diagram illustrates a quota or availability change.

![Illustration of a Claude primary switching to Codex and returning when available](docs/media/fallback.gif)

[Still frame](docs/media/fallback.png) · [Fallback and retry rules](docs/usage.md#fallback-and-recovery)

### See how T3 delegated tasks were routed

Use a configured role prefix such as `[Librarian]` in a T3 delegated task title. The hook applies the thread preset's route. Role labels and recorded model effort are visible in task details, with independent visibility switches for sessions and subagents.

![T3 Subagents panel and the switches for session and subagent effort details](docs/media/delegation.gif)

[Still frame](docs/media/delegation.png) · [Delegation scope](docs/usage.md#delegated-tasks)

### Switch from Android

Type `/t3-orchestrator` in a connected thread to find the mode and preset commands. The question shows the current setup, offers Cancel, and applies changes to the next ordinary turn. Desktop picks up the selection. This demo illustrates the Android flow.

![Simulated Android slash menu, current-preset question, and routing notices](docs/media/android.gif)

[Still frame](docs/media/android.png) · [Android setup and commands](docs/usage.md#android)

### Install, verify, and restore the hook

The installer shows what it will replace, saves a backup, and verifies the hook after restarting T3EX. Settings shows enforcement status and offers **Restore stock archive** when a verified stock backup is available.

![Installer sequence followed by the completed enforcement panel and Restore stock archive button](docs/media/hook.gif)

[Still frame](docs/media/hook.png) · [Hook install, repair, and rollback](docs/install.md#configure-the-hook)

## Project links

- [Troubleshooting](docs/install.md#troubleshooting)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [MIT license](LICENSE) and [bundled T3EX MIT notice](tools/t3ex/LICENSE)
