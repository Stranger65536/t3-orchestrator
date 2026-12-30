const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {execFileSync} = require("node:child_process");
const {pathToFileURL} = require("node:url");
const {makePatch} = require("../tools/build-package.cjs");
const {writeAsar,readAsar,sha256} = require("../tools/t3ex/asar.cjs");
const manifest = require("../plugin.json");
const root = path.resolve(__dirname,"..");
const files = ["plugin.json", ...manifest.entries.web, ...manifest.entries.styles,manifest.entries.server];

test("clean checkout produces identical package bytes and all pinned upgrades", async t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"t3-clean-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const f of [...files,"package.json","tools"])
    fs.cpSync(path.join(root,f),path.join(dir,f),{recursive:true});
  const build = () => {
    execFileSync(process.execPath,["tools/build-package.cjs"],{cwd:dir,env:{...process.env,LOCALAPPDATA:dir}});
    return files.map(f=>fs.readFileSync(path.join(dir,"dist/package",f)));
  };
  const first = build();
  fs.mkdirSync(path.join(dir,"Programs/T3 Code Extensions/resources"),{recursive:true});
  fs.writeFileSync(path.join(dir,"Programs/T3 Code Extensions/resources/server.asar"),"irrelevant");
  assert.deepEqual(build(),first);
  assert.deepEqual(first.at(-1), fs.readFileSync(path.join(root, manifest.entries.server)),
    "Run npm run prepare:github and commit the generated server entry.");
  const text = first.at(-1).toString();
  const patch = JSON.parse(text.match(/^const HOOK_PATCH = (.*);$/m)[1]);
  assert.deepEqual(patch,makePatch());
  assert.equal(patch.upgrades.length,7);
  const server = path.join(dir,"dist/package/server.mjs");
  const lib = await import(pathToFileURL(server));
  const handlers = {};
  lib.activate({dataDir:dir,handle:(name,fn)=>handlers[name]=fn,log:assert.fail});
  assert.deepEqual(await handlers["delegation.status"]({}),{version:0});

  // Use the real packed patcher with a tiny ASAR fixture to exercise receipts
  // and a restore after the short-lived launch plan has gone away.
  const mini = {t3Version:"0.1.17",key:"main",before:sha256("stock"),after:sha256("patched"),upgrades:[],edits:[{from:"stock",to:"patched"}]};
  const mini018 = {...mini, t3Version:"0.1.18", after:sha256("new patch"), edits:[{from:"stock",to:"new patch"}]};
  const fixture=path.join(dir,"fixture.mjs");
  fs.writeFileSync(fixture,text
    .replace(/^const HOOK_PATCH = .*;$/m,()=> "const HOOK_PATCH = "+JSON.stringify(mini)+";")
    .replace(/^const HOOK_PATCHES = .*;$/m,()=> "const HOOK_PATCHES = [HOOK_PATCH,"+JSON.stringify(mini018)+"];"));
  const worker=await import(pathToFileURL(fixture));
  const archive=path.join(dir,"test.asar");
  const entry={offset:"0",size:5};
  writeAsar({header:{files:{main:entry}},files:new Map([["main",entry]]),read:()=>Buffer.from("stock")},new Map(),archive);
  const runtime = {key:"runtime",before:sha256("old"),after:sha256("new"),edits:[{from:"old",to:"new"}]};
  const dual=path.join(dir,"dual.asar"),stage=dual+".stage";
  function dualArchive(value){
    const files={main:{offset:"0",size:5},runtime:{offset:"5",size:value.length}};
    writeAsar({header:{files},files:new Map(Object.entries(files)),
      read:key=>Buffer.from(key==="main"?"stock":value)},new Map(),dual);
  }
  dualArchive("bad");
  await assert.rejects(worker.stageHookArchive({archive:dual,stage,patch:{...mini,runtime}}), /does not match the expected hook version/);
  assert.equal(fs.existsSync(stage),false);
  assert.equal(readAsar(dual).read("main").toString(),"stock");
  dualArchive("old");
  await worker.stageHookArchive({archive:dual,stage,patch:{...mini,runtime}});
  assert.equal(readAsar(stage).read("main").toString(),"patched");
  assert.equal(readAsar(stage).read("runtime").toString(),"new");
  const upgraded = stage + ".upgrade";
  const menuPatch = {...mini, runtime, after:sha256("menu"), upgrades:[
    {before:mini.after, keepRuntime:true, edits:[{from:"patched",to:"menu"}]},
  ]};
  await worker.stageHookArchive({archive:stage, stage:upgraded, patch:menuPatch});
  assert.equal(readAsar(upgraded).read("main").toString(),"menu");
  assert.equal(readAsar(upgraded).read("runtime").toString(),"new");
  const refreshed = stage + ".refresh";
  await worker.stageHookArchive({archive:upgraded, stage:refreshed, patch:{
    ...mini, after:sha256("refreshed"),
    upgrades:[{before:menuPatch.after, runtimeBefore:runtime.after, edits:[{from:"menu",to:"refreshed"}]}],
    runtime:{...runtime, after:sha256("fixed"),
      upgrades:[{before:runtime.after, edits:[{from:"new",to:"fixed"}]}]},
  }});
  assert.equal(readAsar(refreshed).read("runtime").toString(),"fixed");
  const activePlan=path.join(dir,"active.json"), file=path.join(dir,"launch.json");
  const job={archive,activePlan,token:"first",backup:archive+".backup",stage:archive+".pending",operation:"install"};
  async function prepare(plan){
    for(const name of [file,activePlan])fs.writeFileSync(name,JSON.stringify(plan));
    await worker.prepareExternalArchive(file);
    fs.unlinkSync(file);
  }
  const newer = {...job,t3Version:"0.1.18",stage:archive+".newer.pending",backup:archive+".newer.backup"};
  await prepare(newer);
  assert.equal(readAsar(newer.stage).read("main").toString(),"new patch");
  assert.equal(readAsar(archive).read("main").toString(),"stock");
  await prepare(job);
  fs.renameSync(archive,job.backup);
  fs.renameSync(job.stage,archive);
  assert.equal(readAsar(archive).read("main").toString(),"patched");
  const receipt=JSON.parse(fs.readFileSync(job.backup+".receipt.json"));
  assert.equal(receipt.sha256,JSON.parse(fs.readFileSync(activePlan)).originalHash);
  // Load the pinned native host twice to model a process restart. Intercept
  // registration only, so the real policy writer and resolver run on disk.
  const hostFile=path.join(dir,"host.mjs");
  fs.writeFileSync(hostFile,require("../tools/mobile-host.cjs").mobileHost(require("../tools/t3ex/inputs.json").managedHost)+"\nexport {t3xCreateServerHost};");
  const {t3xCreateServerHost}=await import(pathToFileURL(hostFile));
  const hostDir=path.join(dir,"host"), id=manifest.id;
  const scope={threadId:"local",environmentId:"test"};
  fs.writeFileSync(path.join(dir,"environment-id"),"test");
  const hash=sha256(first.at(-1)), fileName="code/"+id+"/"+hash+".mjs";
  fs.mkdirSync(path.join(hostDir,"code",id),{recursive:true});
  fs.writeFileSync(path.join(hostDir,fileName),first.at(-1));
  fs.writeFileSync(path.join(hostDir,"index.json"),JSON.stringify({extensions:[{id,version:manifest.version,sha256:hash,file:fileName}]}));
  const load=async()=>{
    const calls={};
    const host=t3xCreateServerHost({dir:hostDir,importModule:async href=>{
      const mod=await import(href);
      return {activate:api=>mod.activate({...api,handle:(name,fn)=>calls[name]=fn})};
    }});
    await host.reload();
    return {host,calls};
  };
  const initial=await load();
  const target={providerInstanceId:"codex",model:"sol",options:{reasoningEffort:"high"}};
  const policy={label:"Shared",roles:{Build:Array(32).fill(target)}};
  await initial.calls["delegation.apply"]({...scope,policy});
  const reopened=await load();
  assert.deepEqual((await reopened.calls["delegation.status"](scope)).policy,policy);
  assert.deepEqual((await reopened.host.delegationRoute("test","local","[Build] Test")).targets,policy.roles.Build);
  policy.roles.Build.push(target);
  await assert.rejects(reopened.calls["delegation.apply"]({...scope,policy}),/Invalid role targets/);
  await reopened.calls["delegation.apply"]({...scope,policy:null});
  assert.equal(await reopened.host.delegationRoute("test","local","[Build] Test"),null);

  const restore={...job,token:"second",operation:"restore",backup:archive+".second",restoreSource:job.backup,restoreHash:receipt.sha256};
  await prepare(restore);
  assert.equal(sha256(fs.readFileSync(job.stage)),receipt.sha256);
  fs.unlinkSync(job.stage);
  fs.appendFileSync(job.backup,"changed");
  await assert.rejects(prepare(restore),/backup failed verification/);
});
