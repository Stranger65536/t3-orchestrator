export function activate(t3x) {
  const patcher = hookPatcher(t3x, HOOK_PATCH, HOOK_HELPER, HOOK_LAUNCHER, HOOK_POSIX);
  void patcher.resume().catch((error) => t3x.log(error.message));
  t3x.handle("delegation.status", (scope) => {
    if (!t3x.delegation) return { version: 0 };
    return t3x.delegation.status(scope);
  });
  t3x.handle("delegation.apply", async (scope) => {
    if (!t3x.delegation) throw new Error("Install the routing hook from Orchestrator Settings.");
    const result = await t3x.delegation.update(scope);
    await patcher.applied();
    return result;
  });
  t3x.handle("delegation.patchStatus", (scope) => patcher.status(scope));
  t3x.handle("delegation.previewHook", (request) => patcher.preview(request));
  t3x.handle("delegation.installHook", (request) => patcher.install(request));
}
