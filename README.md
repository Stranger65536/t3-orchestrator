# T3 Orchestrator

A T3 Code Extensions (T3EX) plugin for selecting a role and model preset per thread. This release targets the **T3 Code 0.1.17** composer used by T3EX.

## Install

Private routing requires the matching local T3EX companion. Stock T3EX 0.1.17 has no send interceptor or extension API for provider-only context. Close T3EX before opening the companion to avoid forwarding to the running instance. In the companion, use **Settings → Extensions → Browse → Upload ZIP** with `dist/t3-orchestrator-0.8.0.zip`. Approve the background module and T3 internals access. The extension uses the background module to pass role instructions to the local provider context. Stock and remote hosts keep their normal send behavior.

To build the companion on Windows, run `node tools/build-host.cjs` with the matching T3 Code Extensions installation in LocalAppData and the t3code-extensions source next to this repository. The script verifies two pinned module hashes, copies the installed application to a fresh `dist/T3EX-Orchestrator` directory, changes only the copy, and verifies both rebuilt modules. The copy shares T3's user profile. A host upgrade requires a compatible rebuild.

## Send a message

Choose a role next to Attach. **Default** keeps T3’s selected provider, model and options. Named presets resolve the parent and child models from the provider catalog. Send normally. Switching providers still requires confirmation. Plan uses native plan mode. Slash commands, idle compaction and manual continuation bypass the extension.

The local command hook leaves the message and attachments unchanged. The background module delivers role and routing policy as provider app context, outside the saved chat text. Providers decide how to consume context and may reference it in their answers. This is not private reasoning. For retries, the module keeps up to 512 message-specific entries in memory, expiring after 24 hours. Restarting or disabling the module drops pending entries. A queued message dispatched after eviction will lack its policy.

| Preset | Orchestrator and Quick | Builder and Test Engineer | Plan, Oracle, and review | Explorer | Librarian |
|---|---|---|---|---|---|
| Claude only | Sonnet 5.5 medium | Sonnet 5.5 medium | Opus 5.5 high | Haiku 5.5 low | Haiku 5.5 medium |
| Codex only | Sol 6.2 Fast medium | Sol 6.2 Fast high | Astra 6.3 high | Luna 6 Fast low | Luna 6 Fast medium |
| DeepSeek 1214 via OpenCode | DeepSeek high | DeepSeek max | DeepSeek max | DeepSeek high | DeepSeek high |
| Claude + Codex | Sonnet medium → Sol Fast medium | Sonnet medium → Sol Fast high | Opus high → Astra high | Luna Fast low → Haiku low | Luna Fast medium → Haiku medium |

Open **Settings → Extensions → T3 Orchestrator → Settings** and expand a preset to preview its assignments. Presets start expanded. Select any cell to start editing, then save or cancel the changes. Choose **Edit preset**, then click a model to open the searchable picker. Model lists only the selected provider’s models. Effort includes OpenCode reasoning variants. Compatible choices carry over when switching models. Use ↑ and ↓ to navigate search results or press Enter to select the first match. Click an effort level or drag the rail. With an effort button focused, use ↑, ↓, Home or End to change levels. Escape closes the picker and returns focus to the model button. The **+** button adds a fallback, and the arrows set fallback order. Remove every target in a role group to disable it. Saved changes apply across threads. If you remove a selected preset, the thread asks you to select another.

Catalog validation removes unavailable child targets and blocks preparation when the parent lacks the requested model or an exact option value. If a catalog change invalidates a selection, update the preset before sending again.

## Specialist routing

Orchestrator and Plan prepare instructions for native T3 child tasks. The T3 parent agent calls `delegate_task` with the supplied provider, model, and options. It checks child availability before dispatch and follows the existing T3 permissions and approvals. The extension supplies routing instructions on send. Child selection and tool execution occur inside the active parent turn.

The active thread shows its role next to its title. The Subagents panel recognizes role prefixes such as `[Librarian]` on child titles.

Librarian uses Context7 for version-specific library documentation when the selected harness exposes it, with official docs or upstream source as evidence when needed. Explorer focuses on local paths and symbols. Separate build, test, review, CI, and visual specialists carry narrow scope and optional skills for their task. Skills and MCP authentication come from the selected harness. For instance, a native OpenCode child needs working Context7 access in OpenCode.

When using preset routing, set Model Advisor to **Off** for that thread to avoid competing routing instructions. Popped-out windows use T3's native composer controls. The bridge is pinned to the 0.1.17 bundle and reports an unavailable state when that interface is absent.

## Verify and package

```powershell
npm test
New-Item -ItemType Directory -Force dist | Out-Null
Compress-Archive -LiteralPath @('plugin.json', 'routing.js', 'composer.js', 'menus.js', 'settings.js', 'web.js', 'styles.css', 'server.mjs') -DestinationPath 'dist/t3-orchestrator-0.8.0.zip' -Force
```

Tag each release commit with an annotated `v<version>` tag matching `plugin.json`.
