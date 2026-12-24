"use strict";
const assert = require("node:assert/strict");

// Keep the route and its mobile selection in the same atomic policy record.
// A Default record carries no role constraints and must resolve as unmanaged.
function mobileHost(source) {
  function edit(from, to) {
    assert.equal(source.split(from).length, 2);
    source = source.replace(from, () => to);
  }
  edit("threadId, policy}) {", "threadId, policy, selection, expectedRevision}) {");
  edit("if (policy === null) {", `if (expectedRevision !== undefined && (previous?.selection?.revision ?? null) !== expectedRevision)
      throw new Error("The preset changed. Reopen the picker.");
    if (policy === null && !selection) {`);
  edit("if (!policy || typeof policy.label", `const isDefault = policy === null;
    if (isDefault) policy = { label:"Default", roles:{} };
    if (!policy || typeof policy.label`);
  edit("const record = { owner: id, label: policy.label, roles: policy.roles };",
    "const record = { owner: id, label: policy.label, roles: policy.roles, selection, isDefault };");
  edit("if (!route) return null;", "if (!route || route.isDefault) return null;");
  edit("policy: record?.owner === id ?", "mobile:true, selection:record?.owner === id ? record.selection : undefined, policy: record?.owner === id && !record.isDefault ?");
  return source;
}

function delegationHost(source) {
  function edit(from, to) {
    assert.equal(source.split(from).length, 2);
    source = source.replace(from, () => to);
  }
  edit(
    "async function delegationRoute(environmentId, threadId, title) {",
    `async function delegationActive(environmentId, threadId) {
    if (!environmentId || !threadId || !(await isRoutingEnvironment(environmentId))) return null;
    const route = await loadRoute(environmentId, threadId);
    return route && !route.isDefault ? { managed: true, label: route.label } : null;
  }

  async function localDelegationActive(threadId, parentThreadId) {
    const { fs, path } = await builtins();
    let local;
    try { local = (await fs.readFile(path.join(dir, "..", "environment-id"), "utf8")).trim(); }
    catch { return null; }
    for (const id of [threadId, parentThreadId]) {
      if (!id) continue;
      const active = await delegationActive(local, id);
      if (active) return active;
    }
    return null;
  }

  async function delegationRoute(environmentId, threadId, title) {`
  );
  edit("    delegationRoute,\n", "    delegationRoute,\n    delegationActive,\n    localDelegationActive,\n");
  return source;
}

function surfaceEdit() {
  const from = 'tH(zi(e,{createdBy:`user`,creationSource:(`creationSource`in e?e.creationSource:void 0)??`web`})';
  return {from,to:from.replace("creationSource:",'creationSource:n.surface==="mobile"?"mobile":')};
}
module.exports = { mobileHost, delegationHost, surfaceEdit };
