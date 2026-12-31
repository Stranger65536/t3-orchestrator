export function activate(t3x) {
  const patcher = hookPatcher(t3x, HOOK_PATCHES, HOOK_HELPER, HOOK_LAUNCHER, HOOK_POSIX);
  const mobile = mobileBridge(t3x);
  t3x.handle("mobile.catalog", mobile.publish);
  if (t3x.delegation) globalThis[mobileKey] = mobile;
  const hooks = roleHooks(t3x, ROLE_HOOK);
  t3x.handle("roleHooks.status", (request) => hooks.status(request));
  t3x.handle("roleHooks.apply", (request) => hooks.apply(request));
  void patcher.resume().catch((error) => t3x.log(error.message));
  t3x.handle("delegation.status", async (scope) => {
    if (!t3x.delegation) return { version: 0 };
    const status = await t3x.delegation.status(scope);
    return { ...status, compatible: !status.remote && await patcher.compatible() };
  });
  t3x.handle("delegation.apply", async (scope) => {
    if (!t3x.delegation) throw new Error("Install the routing hook from Orchestrator Settings.");
    const result = await t3x.delegation.update(scope);
    await patcher.applied();
    return result;
  });
  t3x.handle("delegation.patchStatus", (scope) => patcher.status(scope));
  t3x.handle("delegation.installHook", (request) => patcher.install(request));
  return () => {
    if (globalThis[mobileKey] === mobile) delete globalThis[mobileKey];
  };
}
