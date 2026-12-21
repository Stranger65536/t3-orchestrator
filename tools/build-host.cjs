const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { readAsar, writeAsar, sha256, checkModuleSyntax } = require("../../t3code-extensions/lib/asar.cjs");
const root = path.join(process.env.LOCALAPPDATA, "Programs", "T3 Code Extensions");
const out = path.resolve(__dirname, "../dist/T3EX-Orchestrator");
const archive = readAsar(path.join(root, "resources/server.asar"));
const changes = new Map();
function patch(file, hash, fn) {
  const key = "apps/server/dist/" + file,
    bytes = archive.read(key);
  assert.equal(sha256(bytes), hash, "Unsupported T3EX build");
  const updated = Buffer.from(fn(bytes.toString()));
  checkModuleSyntax(updated, key);
  changes.set(key, updated);
}
function once(text, from, to) {
  assert.equal(text.split(from).length, 2, from);
  return text.replace(from, () => to);
}
patch(
  "client/assets/ownerWindow-C16ireSR.js",
  "3efb76e2da5f27cc5256fbb95b3b4155f618862e2328c96ce09f9a1b739cf17e",
  (text) => {
    const entry = "startTurn:a(`start-turn`,mIt)";
    return (
      once(text, entry, "startTurn:a(`start-turn`,t3oStart)") +
      `
const t3oHandlers=new Map();
export function subscribeTurn(key,fn){
  t3oHandlers.set(key,fn);
  return ()=>{if(t3oHandlers.get(key)===fn)t3oHandlers.delete(key)};
}
function t3oStart(input,registry,env){
  const handler=t3oHandlers.get(env+":"+input.threadId);
  const message=input.message;
  if(!handler||message?.role!=="user"||!message.messageId||input.manualContinuationOfRunId||
     message.idleCompaction||message.text?.trimStart().startsWith("/"))return mIt(input);
  return N("T3EX.routeTurn")(function*(){
    const route=yield*z1({try:()=>handler(message.messageId,input.modelSelection),catch:error=>error});
    if(!route)return yield*mIt(input);
    const next={...input,...route};
    if(input.bootstrap?.createThread)next.bootstrap={...input.bootstrap,createThread:{...input.bootstrap.createThread,...route}};
    return yield*mIt(next);
  })();
}
`
    );
  }
);
patch("runtimeLayer-DqZL6Unq.mjs", "ead3df61f8e4a7d4298fb746695d51a591b0b826dd50d63a680e5c525bdb1081", (text) => {
  const apply = (ctx, thread, id) => "globalThis.__t3oContext?.(" + ctx + "," + thread + "," + id + ")??" + ctx;
  text = once(
    text,
    "...Et.length===0?{}:{appContext:Et}",
    "appContext:(" + apply("Et", "f.run.threadId", "f.message.messageId") + ")"
  );
  text = once(
    text,
    "...S.length===0?{}:{appContext:S},message:{messageId:x.id",
    "appContext:(" + apply("S", "t.threadId", "x.id") + "),message:{messageId:x.id"
  );
  return text + "\nglobalThis.__t3oContextVersion=1;\n";
});
assert(!fs.existsSync(out), "Use a fresh output directory.");
fs.cpSync(root, out, {
  recursive: true,
  filter: (p) => path.relative(root, p) !== path.join("resources", "server.asar"),
});
const dest = path.join(out, "resources/server.asar");
writeAsar(archive, changes, dest);
const verified = readAsar(dest);
for (const [k, v] of changes) assert(verified.read(k).equals(v));
console.log("Verified T3EX companion", out);
