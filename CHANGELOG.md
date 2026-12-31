# Changelog

## v0.18.0

- Add an Orchestrator role hook for Claude and Codex. Selecting the Orchestrator role now gives the thread its rules at start, resume and compaction, and when the role changes. With a named preset it also blocks the native subagent tool, so delegation follows the preset.
- Add an **Orchestrator role hook** card to Settings. It lists your providers, shows whether the hook is installed and matches this version, and offers Install, Repair or Uninstall. Your other settings and hooks are kept.
- Restore subagent and session effort labels on T3 Code 0.1.18. Labels no longer depend on minified component names, and delegated subagents take their effort from the child thread.

After updating, open Orchestrator Settings, select **Install** for Claude or Codex, and start a new thread. The hook needs Node.js on `PATH` and the T3EX routing hook. Codex also needs you to approve it with `/hooks`. The Codex path and the new labels and card inside the T3 app are covered by tests but were not exercised live.

## v0.17.6

- Update the full-catalog Antigravity preset with Neon for orchestration and planning, Carbon for independent review, Helium for coding and lookup, and Hydrogen for documentation. Every role group has an ordered fallback. Review falls back to Opus 5.5 Max where the Antigravity catalog offers it.
- Upgrade unchanged Antigravity presets while preserving custom routes.
- Rename **DeepSeek** to **DeepSeek (OpenCode)** and keep **DeepSeek (Pi)** separate. Existing selections carry over.

Antigravity routes require the corresponding model variants in the connected T3 catalog. The preset was verified with catalog fixtures. Live Antigravity routing was not exercised.


## v0.17.5

- Route reviews and other subagents through T3 delegation when a named preset is active in Pi or OpenCode. The preset selects the role’s provider, model, and effort. Default retains native delegation.
- Reconsider the primary on fresh T3 usage updates. A fresh quota reading can clear a local cooldown before the reported reset, and the desktop rechecks within one minute when telemetry is missing.
- Add built-in DeepSeek (Pi) and Antigravity presets.

After updating the extension, install the updated backend hook from Orchestrator Settings and restart T3EX to activate native delegation enforcement.


## v0.17.4

- Discover enabled providers automatically from the active T3 environment, including Pi. Presets can use Pi’s native Thinking options and models without reasoning controls.
- Rename the built-in presets to **Claude**, **Codex**, **DeepSeek**, and **Claude ➔ Codex**. Existing selections and edited routes carry over.
- Add seven inline 60 fps recordings of the extension UI, including preset creation and editing, model and effort selection, and adding, reordering, and removing fallbacks.


## v0.17.3

- Continue quota-limited runs on the next eligible preset target and record the context handoff result. Update the backend hook after installing this release.
- Improve preset editing and previews on narrow windows, keyboard navigation, and recovery from validation errors.
- Explain manual preset overrides and show a brief route-change highlight with a reduced-motion alternative.
- Clarify installer progress, retry, and completed history.

## v0.17.2

- Added a T3EX installation quick start for Windows, Linux, and macOS based on the English upstream guide.
- Documented that Orchestrator testing covers only shared-data mode.
- Updated the fallback demo and still image to show Claude Sonnet 5.6.

## v0.17.1

- Updated built-in Claude only and Claude + Codex presets to Sonnet 5.6 at Medium effort and Opus 5.6 at High effort.
- Upgraded unchanged built-in presets while preserving customized presets, Haiku 5.5, and existing fallback order.

- Limited hosted CI to Windows and Linux. macOS installation remains supported on compatible builds.

## v0.17.0

- Added a generated GitHub install entry so T3EX Community can install a release directly from the repository root.
- Added the project MIT license and a publishing guide. The ZIP includes the license.
- Reworked the README and added guides for installation, presets, fallback, delegation, Android and recovery, with a six-part visual tour.

## v0.16.1

- Advertised the mode and preset commands in the slash menu, including Android provider and workspace catalogs.
- Allowed upgrading the catalog hook while retaining the v0.16.0 runtime module.

## v0.16.0

- Added native mode and preset questions for Android, with current choices and Cancel.
- Shared the thread selection and preset catalog between desktop and Android.
- Added start and completion routing notices for ordinary mobile turns.

## v0.15.0

- Pinned the supported T3EX patch inputs and verified generated server syntax and legacy upgrades during packaging.
- Verified rollback backup receipts and installer recovery.
