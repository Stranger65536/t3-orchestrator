const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compileFunction } = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const source = require("../plugin.json").entries.web.map(f => readFileSync(join(__dirname,"..",f),"utf8")).join("\n");

function fixture() {
  const state = new Map(), backend = new Map();
  const chat = {environmentId:"env", threadKey:"env:a"};
  const get = (k,d) => state.get(k) ?? d;
  const host = {
    register(){}, settings(){}, h(){}, chat:{last:()=>chat},
    React:{ useRef:current=>({current}), useLayoutEffect:f=>f(), useState:v=>[v,()=>{}] },
    storage:{get,use:get,set:async(k,v)=>state.set(k,v)},
    server:{compatible:true, async call(name,{threadId,policy}){
      if (name==="delegation.status") return {version:1,compatible:this.compatible,policy:backend.get(threadId)??null};
      if (!this.ignore) backend.set(threadId,policy);
    }}
  };
  const api = compileFunction(source+"\nreturn {ThreadControls,clearPresetThreads,reconcileThreadPreset,validatePreset,presets,delegationPolicy}",["host"])(host);
  return {...api,state,backend,chat,host};
}

test("manual model choice following native draft release clears policy before send", async()=>{
  const {state,chat,backend,ThreadControls,delegationPolicy,presets}=fixture();
  state.set("thread:env:a",{role:"builder",preset:"codex-only"});
  backend.set("a",delegationPolicy("codex-only",presets));
  let draft={},watch,send;
  function select(model){
    draft={modelSelectionExplicit:true,activeProvider:"codex",modelSelectionByProvider:{codex:{instanceId:"codex",model}}};
    watch();
  }
  ThreadControls({chat, catalog:[{instanceId:"codex",models:[{id:"gpt-6.2-sol",options:[
    {id:"reasoningEffort",values:["high"]},{id:"serviceTier",values:["priority"]}
  ]}]}], bridge:{readDraft:()=>draft, subscribeDraft:f=>watch=f, sync:(_,s)=>select(s.model),subscribeTurn:(_,f)=>send=f}});
  draft={}; watch(); select("gpt-6.3-astra");
  assert.deepEqual(await send(draft.modelSelectionByProvider.codex),{interactionMode:"default"});
  assert.equal(state.get("thread:env:a").preset,"default");
  assert.equal(backend.get("a"),null);
});

test("reopen, repair, remove across threads and keep unrelated selections", async()=>{
  const f=fixture();
  const keys=["thread:env:a","thread:env:b","thread:env:c"];
  for(const k of keys) f.state.set(k,{preset:k===keys[2]?"claude-only":"codex-only",role:"planner"});
  await f.reconcileThreadPreset(f.chat);
  assert.equal(Object.keys(f.backend.get("a").roles).length,19);
  f.backend.set("b",f.backend.get("a"));
  await f.clearPresetThreads("codex-only",keys);
  for(const name of ["a","b"]){
    assert.equal(f.backend.get(name),null);
    assert.deepEqual(f.state.get("thread:env:"+name),{preset:"default",role:"planner",presetExplicit:true});
  }
  assert.equal(f.state.get(keys[2]).preset,"claude-only");
  f.state.set(keys[0],{preset:"deleted"});
  assert.equal((await f.reconcileThreadPreset(f.chat)).preset,"default");
  assert.throws(()=>f.validatePreset(" DEFAULT ",{},{},"id",[]),/reserved/);
});

test("native draft changes keep the Orchestrator preset and its backend role routes", async () => {
  const {state, chat, backend, ThreadControls, delegationPolicy, presets} = fixture();
  const policy = delegationPolicy("codex-only", presets);
  state.set("thread:env:a", {role: "orchestrator", preset: "codex-only"});
  backend.set("a", policy);
  let draft = {}, watch, send;
  const row = presets["codex-only"].lanes.router[0];
  const catalog = [{
    instanceId: row.instanceId,
    models: [{id: row.model, options: Object.entries(row.options).map(([id, value]) => ({id, values: [value]}))}],
  }];
  ThreadControls({chat, catalog, bridge: {
    readDraft: () => draft,
    subscribeDraft: callback => { watch = callback; },
    subscribeTurn: (_, callback) => { send = callback; },
    sync() {},
  }});
  const native = {instanceId: row.instanceId, model: "other-model"};
  draft = {modelSelectionExplicit: true, activeProvider: row.instanceId, modelSelectionByProvider: {[row.instanceId]: native}};
  watch();
  assert.equal((await send(native)).modelSelection.model, row.model);
  assert.equal(state.get("thread:env:a").preset, "codex-only");
  assert.deepEqual(backend.get("a"), policy);
});

test("a named send rejects old hooks and writes that did not stick",async()=>{
  const f=fixture();
  f.state.set("thread:env:a",{preset:"codex-only"});
  f.host.server.compatible=false;
  await assert.rejects(f.reconcileThreadPreset(f.chat),/Repair/);
  f.host.server.compatible=true;
  f.host.server.ignore=true;
  await assert.rejects(f.reconcileThreadPreset(f.chat),/verify/);
});

test("a mobile selection wins on reopen, then a fresh desktop choice takes effect", async()=>{
  const {state,chat,host,reconcileThreadPreset,delegationPolicy,presets}=fixture();
  const key="thread:env:a";
  state.set(key,{role:"builder", preset:"claude-only", presetExplicit:true});
  let selection={role:"planner",preset:"codex-only",revision:"new"};
  let policy=delegationPolicy(selection.preset,presets);
  const applied=[];
  host.server.call=async (name, input)=>{
    if(name==="mobile.catalog") return assert.deepEqual(input,presets);
    if(name==="delegation.status")return {version:1,compatible:true,mobile:true,selection,policy};
    assert.equal(input.expectedRevision,selection.revision);
    applied.push(input.selection);
    selection=input.selection;
    policy=input.policy;
  };
  await reconcileThreadPreset(chat);
  assert.equal(state.get(key).role,"planner");
  assert.equal(state.get(key).preset,"codex-only");
  assert.equal(applied.length,0);
  state.set(key,{...state.get(key),role:"quick"});
  await reconcileThreadPreset(chat);
  assert.deepEqual(applied,[{role:"quick",preset:"codex-only",revision:"new"}]);
  selection={role:"quick",preset:"default",revision:"latest"};
  policy=null;
  await reconcileThreadPreset(chat);
  assert.equal(state.get(key).preset,"default");
  assert.equal(applied.length,1);
});

test("a managed send stops when the backend retains a different role", async () => {
  const {state, chat, host, reconcileThreadPreset, delegationPolicy, presets} = fixture();
  state.set("thread:env:a", {role: "orchestrator", preset: "codex-only", mobileRevision: "rev"});
  const policy = delegationPolicy("codex-only", presets);
  const selection = {role: "builder", preset: "codex-only", revision: "rev"};
  host.server.call = async name => {
    if (name === "delegation.status")
      return {version: 1, compatible: true, mobile: true, selection, policy};
  };
  await assert.rejects(reconcileThreadPreset(chat), /verify the selected role and preset/);
});
