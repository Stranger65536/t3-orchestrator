export function activate(t3x) {
  t3x.handle("delegation.status", scope => {
    if (!t3x.delegation) return {version:0};
    return t3x.delegation.status(scope);
  });
  t3x.handle("delegation.apply", scope => {
    if (!t3x.delegation) throw new Error("Update T3EX to enable delegated-task preset enforcement.");
    return t3x.delegation.update(scope);
  });
}
