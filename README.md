# T3 Orchestrator

A T3 Code Extensions (T3EX) plugin for selecting a role and model preset per thread. This release targets the **T3 Code 0.1.17** composer used by T3EX.

## Install

In T3EX, open **Settings → Extensions → Add local extension** and choose this repository. For a ZIP install, select **Browse → Upload ZIP** and choose `dist/t3-orchestrator-0.7.0.zip` in the file picker. Confirm the local source when the install dialog appears. The extension requests read access to T3's provider catalog and thread metadata for model options and role labels.

## Prepare a turn

1. Select a **Role** beside **Attach**. Choose **Orchestrator**, **Plan**, **Build**, **Quick**, or a specific specialist such as **Librarian**. A new selection starts from the native agent role or Plan mode when available. Otherwise it defaults to **Orchestrator**.
2. Select a preset. The selections are saved for this thread and environment.
3. Type your request in T3's composer and click **Prepare turn**. This prepares the draft with the selected parent model, explicit effort, interaction mode, and role instructions. A provider change asks for confirmation.
4. Review the draft and send it with T3's regular Send control.

Use **Prepare turn** for each turn you want to route. It leaves existing attachments in the composer. An edited draft can be prepared again without accumulating headers. **Plan** selects T3's native plan interaction mode. **Quick** limits the prepared instructions to one bounded task.

| Preset | Orchestrator and Quick | Builder and Test Engineer | Plan, Oracle, and review | Explorer | Librarian |
|---|---|---|---|---|---|
| Claude only | Sonnet 5.5 medium | Sonnet 5.5 medium | Opus 5.5 high | Haiku 5.5 low | Haiku 5.5 medium |
| Codex only | Sol 6.2 Fast medium | Sol 6.2 Fast high | Astra 6.3 high | Luna 6 Fast low | Luna 6 Fast medium |
| DeepSeek 1214 via OpenCode | DeepSeek high | DeepSeek max | DeepSeek max | DeepSeek high | DeepSeek high |
| Claude + Codex | Sonnet medium → Sol Fast medium | Sonnet medium → Sol Fast high | Opus high → Astra high | Luna Fast low → Haiku low | Luna Fast medium → Haiku medium |

Open **Settings → Extensions → T3 Orchestrator → Settings** and expand a preset to preview its assignments. Presets start expanded. Select any cell to start editing, then save or cancel the changes. Choose **Edit preset**, then click a model to open the searchable picker. Model lists only the selected provider’s models. Effort includes OpenCode reasoning variants. Compatible choices carry over when switching models. Use ↑ and ↓ to navigate search results or press Enter to select the first match. Click an effort level or drag the rail. With an effort button focused, use ↑, ↓, Home or End to change levels. Escape closes the picker and returns focus to the model button. The **+** button adds a fallback, and the arrows set fallback order. Remove every target in a role group to disable it. Saved changes apply across threads. If you remove a selected preset, the thread asks you to select another.

Catalog validation removes unavailable child targets and blocks preparation when the parent lacks the requested model or an exact option value. If a provider change or catalog update invalidates a pending selection, prepare the draft again.

## Specialist routing

Orchestrator and Plan prepare instructions for native T3 child tasks. The T3 parent agent calls `delegate_task` with the supplied provider, model, and options. It checks child availability before dispatch and follows the existing T3 permissions and approvals. The extension prepares drafts and supplies routing instructions. Child selection and tool execution occur inside the active parent turn.

The active thread shows its role next to its title. The Subagents panel recognizes role prefixes such as `[Librarian]` on child titles.

Librarian uses Context7 for version-specific library documentation when the selected harness exposes it, with official docs or upstream source as evidence when needed. Explorer focuses on local paths and symbols. Separate build, test, review, CI, and visual specialists carry narrow scope and optional skills for their task. Skills and MCP authentication come from the selected harness. For instance, a native OpenCode child needs working Context7 access in OpenCode.

When using preset routing, set Model Advisor to **Off** for that thread to avoid competing routing instructions. Popped-out windows use T3's native composer controls. The bridge is pinned to the 0.1.17 bundle and reports an unavailable state when that interface is absent.

## Verify and package

```powershell
npm test
New-Item -ItemType Directory -Force dist | Out-Null
Compress-Archive -LiteralPath @('plugin.json', 'routing.js', 'composer.js', 'menus.js', 'settings.js', 'web.js', 'styles.css') -DestinationPath 'dist/t3-orchestrator-0.7.0.zip' -Force
```

Tag each release commit with an annotated `v<version>` tag matching `plugin.json`.
