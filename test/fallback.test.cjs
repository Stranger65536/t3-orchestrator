const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compileFunction } = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const code = require("../plugin.json").entries.web.map(f => readFileSync(join(__dirname,"..",f),"utf8")).join("\n");
const api = compileFunction(code + "\nreturn {validatePreset,rememberRejection,rowAvailable,rowKey,stockTurnHook,selectionFor}",["host"])({register(){},settings(){}});
const fast = {instanceId:"codex",model:"sol",options:{serviceTier:"priority",reasoningEffort:"high"}};
const standard = {...fast,options:{reasoningEffort:"medium",serviceTier:"default"}};
const provider = {instanceId:"codex",models:[{id:"sol",options:[
  {id:"reasoningEffort",values:["medium","high"]},{id:"serviceTier",values:["default","priority"]}
]}]};

test("row identity survives native conversion while usage blocks apply across variants",()=>{
  assert.equal(api.rowKey(fast), api.rowKey(api.selectionFor(fast)));
  const previous = {...fast, options:[{id:"agent",value:"build"},{id:"responseMode",value:"concise"}]};
  assert.equal(api.rowKey(api.selectionFor(fast,previous)),api.rowKey(fast));
  const blocks = new Map();
  api.rememberRejection(blocks, fast, {class:"usage_limit", retryAfterMs:1000}, [provider], 0);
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
    fn:()=>fn=>(...args)=>(async()=>{
      const gen=fn(...args); let step=gen.next();
      while(!step.done) step=gen.next(await step.value);
      return step.value;
    })(),
    tryPromise:function*(o){return yield o.try()},
    catchCause:function*(task,recover){return yield task.catch(error=>recover({reasons:[{_tag:"Fail",error}]}))},
    failCause:c=>Promise.reject(c.reasons[0].error),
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

test("packaged resolver runs all 19 role chains, skips a disabled project provider and recovers",()=>{
  const {makePatch}=require("../tools/build-package.cjs");
  const body=makePatch().edits[0].to;
  const start=body.indexOf('U("T3EX.resolveDelegation")');
  const end=body.indexOf(",y=yield*resolveRuntimeMode",start);
  assert.ok(start>0 && end>start);
  // Interpret just the pinned generator. Keep native target resolution and
  // project access as the two adapters, with no live child launches.
  const resolve=compileFunction("return "+body.slice(start,end),
    ["U","gc","failure$2","parentWorkspaceCwd","resolveTargetRechecking","s","r","f","g","t3xRoute","t"]);
  const effect=run=>({
    *[Symbol.iterator](){return run()},
    pipe(op){return op(this)}
  });
  const U=()=>gen=>(...args)=>effect(()=>gen(...args).next().value);
  const gc=(match,fallback)=>task=>effect(()=>{
    try{return task[Symbol.iterator]().next().value}
    catch(error){if(!match(error))throw error;return fallback()[Symbol.iterator]().next().value}
  });
  const failure=(code,message)=>effect(()=>{throw {code,message}});
  const {delegationPolicy,presets}=compileFunction(code+"\nreturn {delegationPolicy,presets}",["host"])({register(){},settings(){}});
  const routes=Object.values(delegationPolicy("mixed-claude-codex",presets).roles);
  assert.equal(routes.length,19);
  for(const targets of routes) for(const enabled of [false,true]){
    const selected=[];
    const result=resolve(U,gc,failure,()=>effect(()=>"/repo"),({target})=>effect(()=>{
      selected.push(target.providerInstanceId);
      return {modelSelection:{instanceId:target.providerInstanceId,model:target.model,options:target.options}};
    }),{thread:{projectId:"p"}},{
      isProviderInstanceEnabledForProject:({instanceId})=>effect(()=>enabled||instanceId!==targets[0].providerInstanceId)
    },targets.map(t=>({instanceId:t.providerInstanceId})),false,{targets},{})[Symbol.iterator]().next().value;
    const expected=targets[enabled?0:1];
    assert.deepEqual(selected,[expected.providerInstanceId]);
    assert.equal(result.modelSelection.model,expected.model);
    assert.deepEqual(Object.fromEntries(result.modelSelection.options.map(o=>[o.id,o.value])),expected.options);
  }
  const targets = delegationPolicy("deepseek-pi-only",presets).roles["Code Reviewer"];
  const review = requested => resolve(U,gc,failure,()=>effect(()=>"/repo"),
    ({target})=>effect(()=>({modelSelection:{instanceId:target.providerInstanceId,model:target.model,options:target.options}})),
    {thread:{projectId:"p"}},{isProviderInstanceEnabledForProject:()=>effect(()=>true)},
    [{instanceId:"pi"}],false,{targets},{title:"[Code Reviewer] Inspect the diff",target:requested})
    [Symbol.iterator]().next().value;
  assert.throws(()=>review({providerInstanceId:"pi",model:"openrouter/z-ai/glm-5.3-flash"}),
    error=>error.code==="invalid_request" && error.message.includes("deepseek-v4.1-flash-1214"));
  assert.throws(()=>review({options:{thinking:"low"}}),error=>error.code==="invalid_request");
  assert.equal(review({model:targets[0].model,options:{thinking:"max"}}).modelSelection.model,targets[0].model);
  assert.equal(review(undefined).modelSelection.model,targets[0].model);
});
