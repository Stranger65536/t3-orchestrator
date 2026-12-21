const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compileFunction } = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const code = require("../plugin.json").entries.web.map(f => readFileSync(join(__dirname,"..",f),"utf8")).join("\n");
const api = compileFunction(code + "\nreturn {validatePreset,blockKey,rowAvailable,rowKey,stockTurnHook,selectionFor}",["host"])({register(){},settings(){}});
const fast = {instanceId:"codex",model:"sol",options:{serviceTier:"priority",reasoningEffort:"high"}};
const standard = {...fast,options:{reasoningEffort:"medium",serviceTier:"default"}};
const provider = {instanceId:"codex",models:[{id:"sol",options:[
  {id:"reasoningEffort",values:["medium","high"]},{id:"serviceTier",values:["default","priority"]}
]}]};

test("row identity survives native conversion while usage blocks apply across variants",()=>{
  assert.equal(api.rowKey(fast), api.rowKey(api.selectionFor(fast)));
  const blocks = new Map([[api.blockKey(fast,{class:"usage_limit"}),1000]]);
  assert.equal(api.rowAvailable(standard,new Set(),blocks,999),false);
  assert.equal(api.rowAvailable(standard,new Set(),blocks,1000),true);
  assert.equal(api.rowAvailable(standard,new Set([api.rowKey(fast)]),new Map()),true);
  const save = n => api.validatePreset("Local",{build:Array(n).fill(fast)},{},"local",[provider]);
  assert.equal(save(32).lanes.build.length,32);
  assert.throws(()=>save(33),/32/);
});

test("send command retries only confirmed pre-acceptance failures with the next exact row",async()=>{
  // Execute the generator against a minimal Effect adapter.
  const fx = {
    sB:()=>fn=>(...args)=>(async()=>{
      const gen=fn(...args); let step=gen.next();
      while(!step.done) step=gen.next(await step.value);
      return step.value;
    })(),
    JB:function*(o){return yield o.try()},
    Yz:function*(task,recover){return yield task.catch(error=>recover({reasons:[{_tag:"Fail",error}]}))},
    rB:c=>Promise.reject(c.reasons[0].error),
  };
  for(const error of [{accepted:false},{accepted:true},{accepted:false,runId:"running"},{}]){
    const sent=[];
    const command={label:"environment-data:commands:thread:start-turn",async run(_,req){
      sent.push(req.input.modelSelection);
      if(sent.length===1) throw {...error,code:"model_policy_denied"};
    }};
    const original=command.run;
    const off=api.stockTurnHook(command,fx)("env:t",async(_,failure,tried,rejected)=>{
      if(failure) assert.equal(rejected,sent[0]);
      const next=[fast,standard].find(t=>api.rowAvailable(t,tried,new Map()));
      return {modelSelection:api.selectionFor(next)};
    });
    const result=command.run(null,{environmentId:"env",input:{threadId:"t",message:{role:"user",text:"hi"}}});
    if(error.accepted===false&&!error.runId){
      await result;
      assert.deepEqual(sent.map(api.rowKey),[fast,standard].map(api.rowKey));
    }else{
      await assert.rejects(result);
      assert.equal(sent.length,1);
    }
    off();
    assert.equal(command.run,original);
  }
});

test("bundled project checks reject disabled primaries and scoped model quotas before dispatch",()=>{
  const {upgradeResolver}=require("../tools/resolver.cjs");
  const body=upgradeResolver("      const provider = f.find(p => p.instanceId === target.providerInstanceId);      const optionsForT3 =");
  const check=compileFunction(body.slice(0,body.indexOf("      yield* checkAvailability"))+"return checkAvailability")();
  const invoke=(enabled,p=provider)=>check({providerInstanceId:"codex",model:"sol"},[p],"project",{
    *isProviderInstanceEnabledForProject({projectId,instanceId}){
      assert.equal(projectId,"project");assert.equal(instanceId,"codex");return enabled;
    }
  },function*(code){throw Error(code)}).next();
  assert.throws(()=>invoke(false),/provider_unavailable/);
  assert.equal(invoke(true).done,true);
  assert.throws(()=>invoke(true,{...provider,models:[{id:"sol",usageLimits:{windows:[{usedPercent:100}]}}]}),/provider_unavailable/);
});
