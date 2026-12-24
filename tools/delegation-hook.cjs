"use strict";

const NATIVE_DELEGATION_BULLET =
  `Subagents: use your native tool when the child uses your provider, a model it offers and no settings beyond yours (Claude \`Agent\`, \`run_in_background:false\`; Codex \`spawn_agent\`, then wait). Use \`delegate_task\` for another provider's model (native types too), user-asked settings, children past native slots, a separate checkout (\`isolation:"worktree"\`), or \`delegate_task\` by name. Background agent: \`delegate_task\`, never a background \`Agent\`.`;

const DELEGATE_ONLY_BULLET =
  `Use \`delegate_task\` for subagents, including when the child uses your provider and model. Set \`isolation:"worktree"\` for a separate checkout.`;

function mcpPolicyEdits() {
  const from = "if(yield*Vpe(t))return e8({status:202});";
  const to =
    'if(t.headers["x-t3o-delegation-policy"]==="1"){const policy=yield*kl(async()=>{try{return await globalThis.__t3xServer?.delegationActive(n.environmentId,n.thread?.threadId)}catch{return null}});return p8(JSON.stringify(policy??{managed:false}),{status:200,contentType:"application/json"})}' +
    from;
  return [{ from, to }];
}

function piEdits() {
  const helperAnchor = 'pi.on("tool_call", async (event, ctx) => {\n    const mode = runtimeMode();';
  const helperBlock = `const fetchDelegationPolicy = async (signal?: AbortSignal): Promise<{ managed: boolean; label?: string } | null> => {
    const url = env(URL_ENV);
    const bearer = env(TOKEN_ENV);
    if (!url || !bearer) return null;
    try {
      const timeout = AbortSignal.timeout(1500);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          authorization: bearer.startsWith("Bearer ") ? bearer : "Bearer " + bearer,
          "x-t3o-delegation-policy": "1",
        },
        signal: combined,
      });
      if (!response.ok) return null;
      const body = await response.json();
      return body && typeof body.managed === "boolean" ? body : null;
    } catch {
      return null;
    }
  };
  const managedPresetNote = (label?: string) =>
    "\\\\n\\\\nManaged T3 Orchestrator preset active" + (label ? " (" + label + ")" : "") +
    ": do not use Pi's native subagent tool. Use delegate_task with an exact [Role] prefix at the start of title (for example \\\\"[Code Reviewer] ...\\\\").";

  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName === "subagent") {
      const policy = await fetchDelegationPolicy(ctx.signal);
      if (policy?.managed) {
        return {
          block: true,
          reason:
            "T3 Orchestrator preset" + (policy.label ? ' "' + policy.label + '"' : "") +
            " is active on this thread. Do not use Pi's native subagent tool (it bypasses preset routing and inherits the active model). Use delegate_task with an exact [Role] prefix at the start of title (for example \\\\"[Code Reviewer] ...\\\\").",
        };
      }
    }
    const mode = runtimeMode();`;

  const promptAnchor =
    '  // Keep guidance in the system prompt so leading slash commands still expand.\n' +
    '  pi.on("before_agent_start", (event, ctx) => {\n' +
    '    reconcileDiscovery(ctx);\n' +
    '    const orchestration = pi.getActiveTools().includes("subagent") ? ORCHESTRATION_INSTRUCTIONS : DELEGATE_ONLY_INSTRUCTIONS;';
  const promptReplacement =
    '  // Keep guidance in the system prompt so leading slash commands still expand.\n' +
    '  pi.on("before_agent_start", async (event, ctx) => {\n' +
    '    reconcileDiscovery(ctx);\n' +
    '    const policy = await fetchDelegationPolicy(ctx.signal);\n' +
    '    const orchestration = policy?.managed\n' +
    '      ? DELEGATE_ONLY_INSTRUCTIONS + managedPresetNote(policy.label)\n' +
    '      : pi.getActiveTools().includes("subagent") ? ORCHESTRATION_INSTRUCTIONS : DELEGATE_ONLY_INSTRUCTIONS;';

  return [
    { from: helperAnchor, to: helperBlock },
    { from: promptAnchor, to: promptReplacement },
  ];
}

function openCode2Edits() {
  const schemaAnchor = 'as st,yl as ct,ys as lt,zc as R}from"./Schema-s7Tr3pVN.mjs"';
  const schemaTo = 'as st,yl as ct,ys as lt,zc as R,cl as t3oPromise}from"./Schema-s7Tr3pVN.mjs"';
  const importAnchor = 'import{d as hn,p as gn}from"./orchestrationInstructions-DNTfNRBz.mjs";';
  const importTo =
    'import{d as hn,l as t3oSections,p as gn,n as t3oDevice,t as t3oBrowser}from"./orchestrationInstructions-DNTfNRBz.mjs";' +
    'const t3oManaged=threadId=>t3oPromise(async()=>{try{return await globalThis.__t3xServer?.localDelegationActive(threadId)}catch{return null}});' +
    'const t3oDelegateOnly=(label,device,preview)=>t3oSections(!1).join("\\n\\n")+"\\n\\nManaged T3 Orchestrator preset active"+(label?" ("+label+")":"")+": do not use the native subagent tool. Use delegate_task with an exact [Role] prefix at the start of title (for example \\"[Code Reviewer] ...\\")."+(preview?t3oBrowser:"")+(device?"\\n"+t3oDevice+"\\n":"");';
  const rulesAnchor =
    'return sessionRules(t,a,t.runtimeMode===`full-access`?[]:e.grants,n===null?null:yield*mcpServerNameFor(n),{mcpServers:l,staleMcpServers:r.map(e=>e.name).filter(e=>!l.includes(e)),disabledSkills:o?.disabledSkills??[]})';
  const rulesTo =
    'const t3oBase=sessionRules(t,a,t.runtimeMode===`full-access`?[]:e.grants,n===null?null:yield*mcpServerNameFor(n),{mcpServers:l,staleMcpServers:r.map(e=>e.name).filter(e=>!l.includes(e)),disabledSkills:o?.disabledSkills??[]});' +
    'const t3oActive=n===null?null:yield*t3oManaged(n);' +
    'return t3oActive?.managed?[...t3oBase,{action:`subagent`,resource:`*`,effect:`deny`}]:t3oBase';
  const promptAnchor = 'let d=[gn({agentFeedback:l?n.agentFeedback??`off`:`off`,harness:`OpenCode`,model:n.modelSelection.model,runtimePolicy:n.runtimePolicy}),hn(l,r?.capabilities?.has(`device`)===!0,r?.capabilities?.has(`preview`)===!0),';
  const promptTo =
    'const t3oActive=l?yield*t3oManaged(n.threadId):null;' +
    'let d=[gn({agentFeedback:l?n.agentFeedback??`off`:`off`,harness:`OpenCode`,model:n.modelSelection.model,runtimePolicy:n.runtimePolicy}),t3oActive?.managed?t3oDelegateOnly(t3oActive.label,r?.capabilities?.has(`device`)===!0,r?.capabilities?.has(`preview`)===!0):hn(l,r?.capabilities?.has(`device`)===!0,r?.capabilities?.has(`preview`)===!0),';

  return [
    { from: schemaAnchor, to: schemaTo },
    { from: importAnchor, to: importTo },
    { from: rulesAnchor, to: rulesTo },
    { from: promptAnchor, to: promptTo },
  ];
}

function openCode1Edits() {
  const schemaAnchor = 'as Ve,yf as He,yl as Ue,zc as We}from"./Schema-s7Tr3pVN.mjs"';
  const schemaTo = 'as Ve,yf as He,yl as Ue,zc as We,cl as t3oPromise}from"./Schema-s7Tr3pVN.mjs"';
  const importAnchor = 'import{d as Tt,p as Et}from"./orchestrationInstructions-DNTfNRBz.mjs";';
  const importTo =
    'import{d as Tt,l as t3oSections,p as Et,n as t3oDevice,t as t3oBrowser}from"./orchestrationInstructions-DNTfNRBz.mjs";' +
    'const t3oManaged=threadId=>t3oPromise(async()=>{try{return await globalThis.__t3xServer?.localDelegationActive(threadId)}catch{return null}});' +
    'const t3oDelegateOnly=(label,device,preview)=>t3oSections(!1).join("\\n\\n")+"\\n\\nManaged T3 Orchestrator preset active"+(label?" ("+label+")":"")+": do not use the native task tool. Use delegate_task with an exact [Role] prefix at the start of title (for example \\"[Code Reviewer] ...\\")."+(preview?t3oBrowser:"")+(device?"\\n"+t3oDevice+"\\n":"");';
  const submitAnchor = 'if(!u)return yield*sdkCall(`session.promptAsync`,c,sendIfLive(e=>I.session.promptAsync(c,{signal:e}))).pipe(de);';
  const submitTo =
    'const t3oActive=Pe?yield*t3oManaged(e.appThread.id):null;' +
    'const t3oWantDeny=Boolean(t3oActive?.managed);' +
    'if(e.t3oTaskDenied!==t3oWantDeny){' +
    'const t3oDisabled=(yield*x.read(e.appThread.id))?.tools?.disabledSkills??[];' +
    'const t3oBase=openCodePermissionRules(t.runtimePolicy,t3oDisabled);' +
    'const t3oPerms=t3oWantDeny?[...t3oBase,{permission:`task`,pattern:`*`,action:`deny`}]:t3oBase;' +
    'yield*sdkCall(`session.update`,{sessionID:c.sessionID,permission:t3oPerms},sendIfLive(()=>I.session.update({sessionID:c.sessionID,permission:t3oPerms})));' +
    'e.t3oTaskDenied=t3oWantDeny;}' +
    'const t3oPrompt=t3oWantDeny?{...c,system:[t3oDelegateOnly(t3oActive.label,L?.capabilities?.has(`device`)===!0,L?.capabilities?.has(`preview`)===!0),Et({harness:`OpenCode`,model:t.modelSelection.model,agentFeedback:Pe?t.agentFeedback:`off`,runtimePolicy:t.runtimePolicy})].filter(Boolean).join("\\n\\n")}:c;' +
    'if(!u)return yield*sdkCall(`session.promptAsync`,t3oPrompt,sendIfLive(e=>I.session.promptAsync(t3oPrompt,{signal:e}))).pipe(de);';

  return [
    { from: schemaAnchor, to: schemaTo },
    { from: importAnchor, to: importTo },
    { from: submitAnchor, to: submitTo },
  ];
}

function acpEdits() {
  const stateAnchor = 'i={interactionMode:e.runtimePolicy.interactionMode,hasT3Mcp:n!==void 0,';
  const stateTo =
    't3oActive=n!==void 0?yield*qe(async()=>{try{return await globalThis.__t3xServer?.localDelegationActive(e.threadId)}catch{return null}}):null,' +
    'i={t3oManaged:Boolean(t3oActive?.managed),interactionMode:e.runtimePolicy.interactionMode,hasT3Mcp:n!==void 0,';
  const promptAnchor = 'p=dr({prompt:o,state:i,...l===void 0||u!==void 0?{}:{previousState:l}})';
  const promptTo =
    'p=(t3oP=>i.t3oManaged?t3oP.replace(' +
    JSON.stringify(NATIVE_DELEGATION_BULLET) + ',' +
    JSON.stringify(DELEGATE_ONLY_BULLET) + '+" Managed T3 Orchestrator preset active"+(t3oActive?.label?" ("+t3oActive.label+")":"")+": use delegate_task with an exact [Role] prefix at the start of title (for example \\"[Code Reviewer] ...\\")."):t3oP)(dr({prompt:o,state:i,...l===void 0||u!==void 0||l.t3oManaged!==i.t3oManaged?{}:{previousState:l}}))';
  return [
    { from: stateAnchor, to: stateTo },
    { from: promptAnchor, to: promptTo },
  ];
}

module.exports = { mcpPolicyEdits, piEdits, openCode2Edits, openCode1Edits, acpEdits, NATIVE_DELEGATION_BULLET, DELEGATE_ONLY_BULLET };
