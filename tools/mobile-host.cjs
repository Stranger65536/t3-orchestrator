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

function surfaceEdit() {
  const from = 'tH(zi(e,{createdBy:`user`,creationSource:(`creationSource`in e?e.creationSource:void 0)??`web`})';
  return {from,to:from.replace("creationSource:",'creationSource:n.surface==="mobile"?"mobile":')};
}
module.exports = { mobileHost, surfaceEdit };
