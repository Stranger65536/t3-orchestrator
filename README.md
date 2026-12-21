# T3 Orchestrator

A T3 Code Extensions (T3X) plugin for selecting a mode and model preset per thread. This release targets the **T3 Code 0.1.17** composer used by T3X.

## Install

In T3, open **Settings → Extensions → Add local extension** and choose this repository. For a ZIP install, upload `dist/t3-orchestrator-0.1.0.zip` from **Browse**. A GitHub install uses the same root manifest once the commit is available on GitHub.

## Prepare a turn

1. Select **Build**, **Plan**, **Orchestrator**, or **Quick** beside the model picker.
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

The built-in preset and role definitions live in `routing.js`. Picker entries use these definitions. Catalog validation removes unavailable child targets and blocks preparation when the parent lacks the requested model or an exact option value. If a provider change or catalog update invalidates a pending selection, prepare the draft again.

## Specialist routing

Orchestrator and Plan prepare instructions for native T3 child tasks. The T3 parent agent calls `delegate_task` with the supplied provider, model, and options. It checks child availability before dispatch and follows the existing T3 permissions and approvals. The extension prepares drafts and supplies routing instructions. Child selection and tool execution occur inside the active parent turn.

Librarian uses Context7 for version-specific library documentation when the selected harness exposes it, with official docs or upstream source as evidence when needed. Explorer focuses on local paths and symbols. Separate build, test, review, CI, and visual specialists carry narrow scope and optional skills for their task. Skills and MCP authentication come from the selected harness. For instance, a native OpenCode child needs working Context7 access in OpenCode.

When using preset routing, set Model Advisor to **Off** for that thread to avoid competing routing instructions. Popped-out windows use T3's native composer controls. The bridge is pinned to the 0.1.17 bundle and reports an unavailable state when that interface is absent.

## Verify and package

```powershell
npm test
New-Item -ItemType Directory -Force dist | Out-Null
Compress-Archive -LiteralPath @('plugin.json', 'routing.js', 'composer.js', 'web.js', 'styles.css') -DestinationPath 'dist/t3-orchestrator-0.1.0.zip' -Force
```
