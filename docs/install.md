# Install, configure, and restore

[Back to T3 Orchestrator](../README.md)

Start with the [T3EX host quick start](../README.md#install-t3-code-extensions) if you do not have T3EX installed. Orchestrator has been tested only with T3EX's default shared-data mode. The separate `--isolated` profile remains unverified.

## Compatibility and permissions

| Component | Requirement |
|---|---|
| Desktop composer | T3 Code Extensions (T3EX) targeting T3 Code **0.1.17** or **0.1.18** |
| Local hook installer | A recognized, fingerprint-matched T3 Code **0.1.17** or **0.1.18** backend archive |
| Installer targets | Windows x64, Linux x64 or arm64, and macOS |
| Android | T3 connected to a T3EX environment with the current hook installed |
| Provider | An available provider and model that supports the exact options in the preset |

The extension uses UI access for its controls, T3 internals for composer and thread state, and server access for shared routing and the installer. The installer patches the recognized **T3EX** archive on disk. The local installer refuses unknown builds. For a remote thread, the environment running the thread needs a compatible hook. Windows installation and restart were verified on the reference setup. CI runs on Windows and Linux. The POSIX worker is tested offline, while native macOS relaunch and signing require separate verification.

**Strongly recommended:** Disable Model Advisor's MCP server and remove its routing instructions before enabling Orchestrator. Keep one routing policy active per environment.

## Install the extension

Open **Settings → Extensions → Browse** and select **Install** on the T3 Orchestrator community entry. You can also paste the repository URL into Browse and select **Add** after the repository is public. Use the repository root URL to follow released versions. A tag URL stays pinned to that tag.

For an offline install or a known package, choose **Upload ZIP** and select the release archive. Both installation paths use the same generated server entry. A ZIP, source archive, and unpacked extension folder serve different purposes. Upload the `t3-orchestrator-<version>.zip` release asset in T3EX.

## Configure the hook

1. In T3EX, open **Settings → Extensions → T3 Orchestrator → Settings**.
2. Under **Subagent preset enforcement**, wait for the compatibility check. Select **Install hook and restart** if the panel requests it.
3. Review the operation, archive, backup, executable and working directory in the external PowerShell window or terminal. Finish active turns before entering `YES`.
4. The installer stages and verifies the archive, closes T3EX, saves the previous archive, and restarts T3EX. On macOS it also updates integrity metadata and verifies the re-signed bundle.
5. Reopen your thread. A green status confirms enforcement for the named preset. **Sync preset** repairs a missing or out-of-sync policy when offered.

Use **Restore stock archive** when a verified pre-hook backup is available. The installer shows the restore source and the new backup path before confirmation. Restore leaves the extension and saved presets installed. Keep associated backup receipts with the archive.

## Troubleshooting

| Symptom | What to check |
|---|---|
| **Resolver update required** | Install the updated hook through the extension settings and restart. |
| Unsupported archive | Check the T3EX/T3 version and supported OS. Avoid forcing a patch on a different binary. |
| Preset reports no exact target | Check provider availability, account access, the model ID, effort and variant. Add an eligible fallback if needed. |
| Named preset became Default | Manually choosing a different model returns the thread to Default. Select the named preset again to resume its routes. |
| Android command missing | Reconnect to the hooked environment and type `/t3-orchestrator` at the start of an existing thread. Open the thread on desktop once after upgrading to sync its selection and custom presets. |
| Effort missing in older detail rows | The label appears only when T3 or the provider recorded effort. |
| Subagent uses another provider | Check whether it is provider-native, and whether a T3 delegated task used the exact configured role prefix. |
| Restore unavailable | Confirm that T3EX still has a verified pre-hook backup for that install. |
| Installer reports an error | Read the current step and the external terminal message. Keep the backup and its receipt intact. |
