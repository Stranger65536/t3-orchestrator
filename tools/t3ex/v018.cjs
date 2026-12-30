"use strict";

const { mobileHost, delegationHost } = require("../mobile-host.cjs");
const { mobileMenuSource } = require("../mobile-menu.cjs");
const mobile = require("../mobile-hook.cjs");
const { piEdits } = require("../delegation-hook.cjs");
const pin = require("./inputs.json");
const fingerprints = require("./v018-inputs.json");

const source = fn => fn.toString().replaceAll("\r\n", "\n");
const edit = (from, to) => ({ from, to });
const before = (anchor, insertion) => edit(anchor, insertion + anchor);

function hostEdits() {
  const host = delegationHost(mobileHost(pin.managedHost));
  // Carry just the delegation additions into the newer extension host. It
  // also implements extension event delivery and owns its own RPC lifecycle.
  const block = (start, end) => host.slice(host.indexOf(start), host.indexOf(end, host.indexOf(start)));
  return [
    before("  function makeApi(id, mod, path) {", block("  const ROUTING_HOOK_VERSION", "  function makeApi(id, mod, path) {")),
    before("      usage: Object.freeze({", block("      delegation: Object.freeze({", "      usage: Object.freeze({")),
    before("    async hasSource(driver) {", block("    delegationRoute,\n", "    async hasSource(driver) {")),
  ];
}

function serverEdits(legacy) {
  const delegate = legacy.edits[0].to;
  const prepare = delegate.slice(delegate.indexOf("\n    const t3xPolicyFor"), delegate.indexOf("\n  if(t.target!=="));
  const resolve = delegate.slice(delegate.indexOf('U("T3EX.resolveDelegation")'), delegate.indexOf(',y=yield*resolveRuntimeMode'));
  const stockResolve = "resolveTargetRechecking({parent:o,target:t.target,providers:c,cwd:yield*parentWorkspaceCwd(o),skipProjectEnablementFilter:m,skipAgentModeRefusal:m})";
  const start = 'delegateTask:R(`OrchestratorMcpService.delegateTask`)(function*(e,t){let n=firstLineTitle(t.title),r=t.target===void 0?void 0:remoteTarget(e,t.target.environmentId);';
  const surface = 'uH(hee(e,{createdBy:`user`,creationSource:(`creationSource`in e?e.creationSource:void 0)??`web`})';
  const snapshot = "E=e.workspaceSnapshotsOnDemand?withoutWorkspaceSnapshots(x,e.catalogsPerCwd,e.catalogDigests):x";
  const configStart = 'R(`ws.loadServerConfig`)(function*(e){';
  const stream = "e=>qp(rpcInitialItems([ne.providers]),e),jp((e,t)=>sameJsonValue(e,t))";
  const refresh = "if(e.workspaceSnapshotsOnDemand!==!0)return{providers:n};let s=e.usageLimitsCommand===!0?D5(n,yield*m.current):n;if(r===void 0||o===void 0)return{providers:withoutWorkspaceSnapshots(s)}";
  const scoped = "s.filter(e=>e.instanceId===r).map(t=>{let n=c&&e.machineCatalog===!0?machineCatalogNames(t):void 0;return{...t,models:[],slashCommands:n?.slashCommands??[],skills:n?.skills??[],...n===void 0?{}:{catalogDigest:machineCatalogDigest(t)},workspaceSnapshots:workspaceSnapshotOrCatalog(t,o,c)}})";
  const mcp = "if(yield*Q_e(t))return b4({status:202});";
  return [
    ...hostEdits(),
    edit('zv as wf}from"./Schema-BPjESYgD.mjs"', 'zv as wf,qs as t3oCatchIf}from"./Schema-BPjESYgD.mjs"'),
    edit(start, start + prepare.replace("=> kl(", "=> Qd(").replace('yield* _(e,', 'yield* g(e,').replace("&& i !==", "&& r !==")),
    edit(stockResolve, resolve.replaceAll('U("T3EX.', 'R("T3EX.')
      .replace("parentWorkspaceCwd(s)", "parentWorkspaceCwd(o)")
      .replace("parent:s, target, providers:f, cwd, skipProjectEnablementFilter:g, skipAgentModeRefusal:g", "parent:o, target, providers:c, cwd, skipProjectEnablementFilter:m, skipAgentModeRefusal:m")
      .replace("!t3xRoute || g", "!t3xRoute || m")
      .replace("target, f, s.thread.projectId, r,", "target, c, o.thread.projectId, i,")
      .replace("pipe(gc(", "pipe(t3oCatchIf(")),
    edit(surface, surface.replace("creationSource:", 'creationSource:n.surface==="mobile"?"mobile":')),
    before("function withoutWorkspaceSnapshots(", mobileMenuSource() + "\n"),
    edit(configStart, configStart + "yield*Qd({try:()=>globalThis.__t3xServer?.start()??Promise.resolve(),catch:error=>error});"),
    edit(snapshot, "E=withOrchestratorCommands(" + snapshot.slice(2) + ")"),
    edit(stream, stream.replace(",e),jp", ",e.pipe(Tf(withOrchestratorCommands))),jp")),
    edit(refresh, refresh.replace("providers:n", "providers:withOrchestratorCommands(n)").replace("providers:withoutWorkspaceSnapshots(s)", "providers:withOrchestratorCommands(withoutWorkspaceSnapshots(s))")),
    edit(scoped, "withOrchestratorCommands(" + scoped + ")"),
    before(mcp, 'if(t.headers["x-t3o-delegation-policy"]==="1"){const policy=yield*Qd(async()=>{try{return await globalThis.__t3xServer?.delegationActive(n.environmentId,n.thread?.threadId)}catch{return null}});return a4(JSON.stringify(policy??{managed:false}),{contentType:"application/json"})}'),
  ];
}

function runtimeEdits() {
  const declaration = '$T=q(`orchestrationV2.Orchestrator.layer`)(function*(){';
  const answer = 'if(m.responseCapability.type===`not_resumable`)return yield*new OrchestratorDispatchError';
  const terminal = '...t.terminal.status===`completed`&&t.terminal.reason!==void 0?[';
  const sweep = 'return yield*h4(Vu(f.streamReactorEvents(`withTurnItems`),t=>affectsLimitRecovery(t)?m.invalidate:Y)),';
  const port = (fn, bindings) => source(fn).replace(/\b[A-Za-z_][A-Za-z_0-9]*\b/g, name =>
    Object.hasOwn(bindings, name) ? bindings[name] : name);
  const adapters = [
    mobile.userTurn,
    mobile.pickerEvents,
    port(mobile.orchestratorCall, { P: "L", El: "Ka", ml: "bl" }),
    port(mobile.orchestratorTurn, { Jt: "bn", _e: "De", ef: "wc", Zm: "hf" }),
    port(mobile.orchestratorAnswer, { Ht: "sn", Ut: "fn", ef: "wc", Ct: "Rt" }),
  ].map(value => typeof value === "string" ? value : source(value)).join("\n");
  const quota = port(mobile.recoverQuotaRun, { zy: "z2", Iy: "I2", ml: "bl", zr: "I", Di: "T" });
  return [
    edit("getProviders:hf(M),refresh:t=>Te(t)", "getProviders:(t3oProviders=hf(M)),refresh:t=>Te(t)"),
    edit(declaration, declaration + "\n" + adapters + "\n"),
    ...["withoutGuestAttribution(u)", "_"].map(args => edit("v=yield*bn(" + args + ",p,m)", "v=yield*orchestratorTurn(" + args + ",p,m)")),
    before(answer, 'if(m.id.startsWith("t3o:"))return yield*orchestratorAnswer(t,p,u,f);'),
    before(terminal, '...t.terminal.status==="completed"&&t3oRuns.has(t.run.id)?[{id:yield*allocateEventId(),...notice(t.run.threadId,"t3o:end:"+t.run.id,t.run.ordinal*100+99,u,t3oRuns.get(t.run.id),t.run)}]:[],'),
    before("function threadCreateInitialMessage(t){", "var t3oProviders;const t3oRuns=new Map();\n" + source(mobile.notice) + "\n"),
    before("function limitRecoveryCommand(", quota + "\n"),
    edit(sweep, 'return yield*h4(Vu(f.streamReactorEvents(`withTurnItems`),event=>G(function*(){yield*recoverQuotaRun(event,t,u,p)}).pipe(Q(cause=>{console.warn("t3-orchestrator.quota-resume.failed",event.threadId,cause);return Y})))),' + sweep.slice("return ".length)),
  ];
}

const schema = "./Schema-BPjESYgD.mjs";
const instructions = "./orchestrationInstructions-CdzVKeB0.mjs";
const importPolicy = 'import{uu as t3oPromise}from"' + schema + '";';
const policy = 'const t3oActive=threadId=>t3oPromise({try:()=>Promise.resolve(globalThis.__t3xServer?.localDelegationActive(threadId)),catch:error=>error});';
const guide = 'Use delegate_task with an exact [Role] prefix in the task title when a named T3 Orchestrator preset is active.';

function providerEdits() {
  const [piTool] = piEdits();
  const piChoice = 'const orchestration = pi.getActiveTools().includes("subagent")\n      ? piMcpConfig.ORCHESTRATION_INSTRUCTIONS\n      : piMcpConfig.DELEGATE_ONLY_INSTRUCTIONS;';
  const ocRules = 'return sessionRules(t,a,t.runtimeMode===`full-access`?[]:e.grants,n===null?null:yield*mcpServerNameFor(n),{denyNativeBrowser:!b.external,denyNativeScheduler:n!==null&&!b.external,mcpServers:l,staleMcpServers:r.map(e=>e.name).filter(e=>!l.includes(e)),disabledSkills:o?.disabledSkills??[]})';
  const ocPrompt = 'An(l,a?.capabilities?.has(`device`)===!0,a?.capabilities?.has(`preview`)===!0)';
  const ocV1 = 'u={...c,system:turnSystemPrompt(t,l),...l===void 0?{}:{variant:l}}';
  const acpPrompt = 'g=s?o:yr({prompt:o,state:i,...!d||p!==void 0?{}:{previousState:i}})';
  return {
    "mcpInjection-BuSnEvqh.mjs": [
      piTool,
      edit(piChoice, 'const managed = await fetchDelegationPolicy(ctx.signal);\n    const orchestration = managed?.managed ? piMcpConfig.DELEGATE_ONLY_INSTRUCTIONS + managedPresetNote(managed.label) : ' + piChoice.slice('const orchestration = '.length)),
    ],
    "adapter-C9Z8B9cx.mjs": [
      before('import{g as kn,p as An}from"' + instructions + '";', importPolicy + policy),
      edit(ocRules, 'const t3oRules=' + ocRules.slice("return ".length) +
        ';return n!==null&&(yield*t3oActive(n))?.managed?[...t3oRules,{action:`subagent`,resource:`*`,effect:`deny`}]:t3oRules'),
      before('let u=[kn({agentFeedback:l?', 'const t3oPolicy=l?yield*t3oActive(n.threadId):null;'),
      edit(ocPrompt, '(t3oPolicy?.managed?[' + ocPrompt.replace("An(l,", "An(!1,") + ',' + JSON.stringify(guide) + '].filter(Boolean).join("\\n\\n"):' + ocPrompt + ')'),
    ],
    "adapter-B63BXJ8A.mjs": [
      before('import{g as At,p as jt}from"' + instructions + '";', importPolicy + policy),
      edit(ocV1, 't3oPolicy=yield*t3oActive(t.threadId),u={...c,system:turnSystemPrompt(t,l)+(t3oPolicy?.managed?"\\n\\n"+' + JSON.stringify(guide) + ':""),...l===void 0?{}:{variant:l}}'),
      before('if(yield*o,!f){let t=unseenAppNotes', 'if(Boolean(e.t3oTaskDenied)!==Boolean(t3oPolicy?.managed)){const denied=Boolean(t3oPolicy?.managed);const disabled=(yield*g.read(t.threadId))?.tools?.disabledSkills??[];const base=openCodePermissionRules(t.runtimePolicy,disabled);const permission=denied?[...base,{permission:`task`,pattern:`*`,action:`deny`}]:base;yield*sdkCall(`session.update`,{sessionID:u.sessionID,permission},sendIfLive(()=>j.session.update({sessionID:u.sessionID,permission})));e.t3oTaskDenied=denied;}'),
    ],
    "adapter-B2i7zAAp.mjs": [
      before('function mcpToolExposureMode(', importPolicy + policy),
      edit(acpPrompt, acpPrompt + '+((yield*t3oActive(e.threadId))?.managed?"\\n\\n"+' + JSON.stringify(guide) + ':"")'),
    ],
  };
}

function makePatch018(legacy) {
  const entry = (file, edits) => ({
    key: "apps/server/dist/" + file,
    ...fingerprints[file],
    edits,
  });
  return {
    t3Version: "0.1.18",
    ...entry("server.mjs", serverEdits(legacy)),
    upgrades: [],
    runtime: { ...entry("runtimeLayer-JFlj00pm.mjs", runtimeEdits()), upgrades: [] },
    extras: Object.entries(providerEdits()).map(([file, edits]) => entry(file, edits)),
  };
}

module.exports = { makePatch018 };
