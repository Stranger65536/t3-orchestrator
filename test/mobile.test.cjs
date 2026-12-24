const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {compileFunction} = require("node:vm");
const {pathToFileURL} = require("node:url");
const {makePatch} = require("../tools/build-package.cjs");
const {userTurn, pickerEvents, notice, recoverQuotaRun} = require("../tools/mobile-hook.cjs");
const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root,name),"utf8");
const {presets,delegationPolicy} = compileFunction(read("routing.js")+"\nreturn {presets,delegationPolicy}")();
const thread = {id:"demo", interactionMode:"default", modelSelection:{instanceId:"codex",model:"custom"}};
const providers = [
  {instanceId:"codex", models:["gpt-6.3-astra","gpt-6.2-sol","gpt-6-luna"].map(id => ({id,options:[
    {id:"reasoningEffort",values:["low","medium","high"]},{id:"serviceTier",values:["priority"]},
  ]}))},
  {instanceId:"claudeAgent", models:["sonnet","opus","haiku"].map(name => ({id:"claude-"+name+(name==="haiku"?"-5-5":"-5-6"),
    options:[{id:"effort",values:["low","medium","high"]}]}))},
];

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"t3o-mobile-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,"environment-id"),"test");
  const hostDir = path.join(dir,"host");
  const file = path.join(dir,"host.mjs");
  const patch = makePatch();
  fs.writeFileSync(file,patch.edits[1].to+"\nexport {t3xCreateServerHost};");
  const {t3xCreateServerHost} = await import(pathToFileURL(file));
  const id = "t3-orchestrator", scope = {environmentId:"test",threadId:thread.id};
  const api = {};
  const entry = path.join(dir,"extension.mjs");
  fs.writeFileSync(entry,read("tools/patcher.mjs")+"\n"+read("routing.js")+"\n"+
    read("tools/mobile.mjs")+"\nconst sha256 = bytes => createHash('sha256').update(bytes).digest('hex'); export {mobileBridge};");
  const {mobileBridge} = await import(pathToFileURL(entry));
  const code = Buffer.from("export function activate() {}");
  const hash = require("../tools/t3ex/asar.cjs").sha256(code);
  const location = "code/"+id+"/"+hash+".mjs";
  fs.mkdirSync(path.join(hostDir,"code",id),{recursive:true});
  fs.writeFileSync(path.join(hostDir,location),code);
  fs.writeFileSync(path.join(hostDir,"index.json"),JSON.stringify({extensions:[{id,version:"1",sha256:hash,file:location}]}));
  const host = t3xCreateServerHost({dir:hostDir,importModule:async()=>({activate:module=>{Object.assign(api,module)}})});
  await host.reload();
  const bridge = mobileBridge(api);
  const ask = async field => (await bridge.handle({text:"/t3-orchestrator-"+field},thread,providers)).question;
  const reply = (q,value,catalog=providers) => bridge.handle({answers:{[q.id]:value}},thread,catalog,{questions:[q]});
  return {api,host,bridge,scope,ask,reply,readState:()=>api.delegation.status(scope)};
}

test("mode and preset share desktop routes, skip exhausted primaries and preserve manual Default",async t=>{
  const {host,bridge,ask,reply,readState}=await fixture(t);
  const mode=await ask("mode");
  assert.equal(mode.options.length,20);
  assert.equal(mode.options[0].label,"✓ Orchestrator");
  assert.match(mode.question,/Orchestrator · Default/);
  assert.equal((await reply(mode,{answers:["Plan"]})).interactionMode,"plan");
  const preset=await ask("preset");
  assert.match(preset.question,/Plan · Default/);
  const limited=structuredClone(providers);
  limited[1].usageLimits={windows:[{usedPercent:100}]};
  const picked=await reply(preset,[preset.options.find(o=>o.label==="Claude ➔ Codex").value],limited);
  assert.equal(picked.modelSelection.model,"gpt-6.3-astra");
  assert.deepEqual(picked.modelSelection.options,[{id:"reasoningEffort",value:"high"}]);
  assert.equal((await bridge.handle({text:"normal"},thread,providers)).modelSelection.model,"claude-opus-5-6");
  assert.deepEqual((await readState()).policy,delegationPolicy("mixed-claude-codex",presets));
  assert.equal((await host.delegationRoute("test","demo","[Build] Example")).targets[0].options.effort,"medium");
  assert.equal((await reply(await ask("preset"),"Default")).modelSelection,undefined);
  assert.equal((await readState()).selection.role,"planner");
  assert.equal(await host.delegationRoute("test","demo","[Build] Example"),null);
});

test("cancel, unsupported targets, stale catalog and stale desktop updates never override a selection",async t=>{
  const {api,scope,ask,reply,readState,bridge}=await fixture(t);
  const custom = {mine:{...presets["codex-only"],label:"My preset"}};
  await bridge.publish(custom);
  const question=await ask("preset");
  assert.deepEqual(question.options.map(x=>x.label),["✓ Default","My preset","Cancel"]);
  const before=await readState();
  assert.ok((await reply(question,"Cancel")).cancelled);
  assert.ok((await reply(question,["cancel"])).cancelled);
  await assert.rejects(reply(question,["My preset","Default"]),/Choose one/);
  await assert.rejects(reply(question,"My preset",[]),/no exact target/);
  assert.deepEqual(await readState(),before);
  await bridge.publish({...custom,other:{...custom.mine,label:"Other"}});
  await assert.rejects(reply(question,"My preset"),/Setup changed/);
  await reply(await ask("preset"),"My preset");
  await assert.rejects(api.delegation.update({...scope,expectedRevision:null,policy:null}),/preset changed/);
  assert.equal((await readState()).policy.label,"My preset");
  assert.equal((await api.delegation.status({...scope,threadId:"another"})).policy,null);
});

test("a quota failure selects the next configured target without relying on stale usage snapshots", async t => {
  const {bridge,ask,reply}=await fixture(t);
  await reply(await ask("mode"),"Plan");
  const failed = {instanceId:"claudeAgent",model:"claude-opus-5-6",options:[{id:"effort",value:"high"}]};
  const quota = {class:"usage_limit"};
  assert.equal(await bridge.recover(thread,failed,quota,providers),null);
  await reply(await ask("preset"),"Claude ➔ Codex");
  const next = await bridge.recover(thread,failed,quota,providers);
  assert.equal(next.instanceId,"codex");
  assert.equal(next.model,"gpt-6.3-astra");
  assert.deepEqual(next.options,[{id:"reasoningEffort",value:"high"}]);
  assert.equal(await bridge.recover(thread,next,quota,providers),null);
  assert.equal(await bridge.recover(thread,failed,quota,providers.slice(1)),null);
});

test("the recovery subscriber dispatches a guarded continuation only for the latest quota failure",()=>{
  const run={id:"failed-run",status:"failed",modelSelection:{instanceId:"claudeAgent",model:"opus"}};
  const fallback={instanceId:"codex",model:"astra"};
  const event={type:"run.updated",threadId:thread.id,payload:run};
  const snapshot={thread:{...thread,archivedAt:null,deletedAt:null},runs:[run],turnItems:[],runtimeRequests:[]};
  const dispatched=[];
  let failure={class:"usage_limit"};
  const execute=compileFunction("return ("+recoverQuotaRun.toString()+")",[],{contextExtensions:[{
    globalThis:{[Symbol.for("t3-orchestrator.mobile.v1")]:{recover:()=>fallback}},
    t3oProviders:(function*(){return [];})(), zy:runs=>runs.at(-1), Iy:()=>failure, instanceDisabledForProject:()=>false,
    ml:function* ({try: action}){return action();}, zr:{make:x=>x}, Di:{make:x=>x},
  }]})();
  const store={*getThreadRecords(){return snapshot;}};
  const settings={getSettings:[]};
  const management={*dispatch(command){dispatched.push(command);}};
  [...execute(event,store,management,settings)];
  assert.equal(dispatched[0].manualContinuationOfRunId,run.id);
  assert.equal(dispatched[0].commandId,"t3o:quota-resume:"+run.id);
  assert.equal(dispatched[0].modelSelection,fallback);
  failure={class:"provider_error"};
  [...execute(event,store,management,settings)];
  failure={class:"usage_limit"};
  snapshot.runs.push({id:"new-run",status:"queued"});
  [...execute(event,store,management,settings)];
  assert.equal(dispatched.length,1);
});

test("only human commands open pickers and system notices do not edit messages",()=>{
  const c={createdBy:"user",creationSource:"mobile"};
  assert.ok(userTurn(c));
  for(const patch of [{createdBy:"agent"},{creationSource:"mcp"},{context:{guest:{}}},{scheduledTaskId:"s"},{manualContinuationOfRunId:"r"}])
    assert.equal(userTurn({...c,...patch}),false);
  const events=pickerEvents(thread.id,"t3o:123",2,"now",{id:"q"});
  assert.equal(events[1].payload.status,"pending");
  assert.equal(events[1].payload.id,events[2].payload.requestId);
  assert.equal(events[2].payload.type,"user_input_request");
  assert.equal(events[2].payload.runId,null);
  assert.equal(notice(thread.id,"a",3,"now","Plan · Default").payload.type,"system_notice");
});

test("the mobile menu advertises the actual picker commands in provider and workspace lists",async t=>{
  const {bridge,ask}=await fixture(t);
  const {withOrchestratorCommands}=require("../tools/mobile-menu.cjs");
  const key=Symbol.for("t3-orchestrator.mobile.v1");
  const providerCommand={name:"compact"};
  const providers=[{instanceId:"codex",catalogDigest:"previous",slashCommands:[providerCommand],
    workspaceSnapshots:[{cwd:"test",slashCommands:[providerCommand,{name:"t3-orchestrator-mode"}]}]}];
  assert.equal(withOrchestratorCommands(providers),providers);
  globalThis[key]=bridge;
  t.after(()=>delete globalThis[key]);
  const advertised=withOrchestratorCommands(providers);
  const names=["compact","t3-orchestrator-mode","t3-orchestrator-preset"];
  assert.deepEqual(advertised[0].slashCommands.map(item=>item.name),names);
  assert.deepEqual(advertised[0].workspaceSnapshots[0].slashCommands.map(item=>item.name),names);
  assert.notEqual(advertised[0].catalogDigest,providers[0].catalogDigest);
  assert.equal(providers[0].slashCommands.length,1);
  assert.deepEqual(withOrchestratorCommands(advertised),advertised);
  for(const item of bridge.commands) {
    const command=item.name.slice("t3-orchestrator-".length);
    const label=command==="mode"?"role":command;
    assert.match((await ask(command)).question,new RegExp("Which "+label));
    const sent=await bridge.handle({text:"/"+item.name+" "},thread,providers);
    assert.match(sent.question.question,new RegExp("Which "+label));
  }
});

test("upgrade replaces untouched legacy presets and recognizes their saved policies", () => {
  const { presets, delegationPolicy, legacyPresets, upgradePresetCatalog, presetMatchesPolicy } =
    compileFunction(read("routing.js") +
      "\nreturn {presets,delegationPolicy,legacyPresets,upgradePresetCatalog,presetMatchesPolicy}")();
  const saved = structuredClone(legacyPresets);
  saved["claude-only"].lanes.review[0] = {
    ...saved["claude-only"].lanes.review[0], options: {effort:"max"}
  };
  saved["codex-only"] = { ...presets["codex-only"], label: "Codex only" };
  saved.custom = { ...presets["codex-only"], label: "Codex only" };
  const upgraded = upgradePresetCatalog(saved);
  assert.equal(upgradePresetCatalog(saved),upgraded);
  assert.equal(upgraded["claude-only"].label,"Claude");
  assert.equal(upgraded["claude-only"].lanes,saved["claude-only"].lanes);
  assert.equal(upgraded["codex-only"].label,"Codex");
  assert.equal(upgraded.custom,saved.custom);
  assert.equal(upgraded["deepseek-opencode-only"],undefined);
  assert.ok(presetMatchesPolicy("codex-only",upgraded,delegationPolicy("codex-only",saved)));
  for (const label of ["DeepSeek", "DeepSeek 1214 via OpenCode"]) {
    const old = { "deepseek-opencode-only": { ...presets["deepseek-opencode-only"], label } };
    const renamed = upgradePresetCatalog(old);
    assert.equal(renamed["deepseek-opencode-only"].label, "DeepSeek (OpenCode)");
    assert.equal(renamed["deepseek-opencode-only"].lanes, old["deepseek-opencode-only"].lanes);
    assert.ok(presetMatchesPolicy("deepseek-opencode-only", renamed, delegationPolicy("deepseek-opencode-only", old)));
  }
  assert.equal(upgraded["mixed-claude-codex"].lanes.router[0].model,"claude-sonnet-5-6");
  assert.equal(upgraded["mixed-claude-codex"].lanes.reasoning[0].model,"claude-opus-5-6");
  assert.deepEqual(upgraded["mixed-claude-codex"].lanes.lookup,presets["mixed-claude-codex"].lanes.lookup);
  assert.ok(presetMatchesPolicy("mixed-claude-codex",structuredClone(upgraded),
    delegationPolicy("mixed-claude-codex",legacyPresets)));
  assert.equal(presetMatchesPolicy("claude-only",upgraded,delegationPolicy("claude-only",legacyPresets)),false);
  const id = "antigravity-only";
  assert.equal(upgraded[id], presets[id]);
  assert.ok(presetMatchesPolicy(id, upgraded, delegationPolicy(id, legacyPresets)));
  const edited = structuredClone(legacyPresets[id]);
  edited.lanes.build = edited.lanes.review;
  assert.equal(upgradePresetCatalog({ [id]: edited })[id], edited);
});
