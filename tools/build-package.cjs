"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { readAsar, sha256, checkModuleSyntax } = require("./t3ex/asar.cjs");
const { upgradeResolver, guardExplicitTarget } = require("./resolver.cjs");
const { runtimeEdits, quotaEdits } = require("./mobile-hook.cjs");
const { mobileMenuEdits } = require("./mobile-menu.cjs");
const { mobileHost, delegationHost, surfaceEdit } = require("./mobile-host.cjs");
const { mcpPolicyEdits, piEdits, openCode2Edits, openCode1Edits, acpEdits } = require("./delegation-hook.cjs");
const pin = require("./t3ex/inputs.json");
const { makePatch018 } = require("./t3ex/v018.cjs");
const project = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(project, file), "utf8").replaceAll("\r\n", "\n");

function makePatch() {
  assert.equal(sha256(JSON.stringify(pin)), "90cdde3a8be8b7f0405e350a8b9e725d8983aff6bf60370fbb9ad7abe06b2557",
    "Verify all T3EX input fingerprints before updating the release pin");
  const previous = upgradeResolver(pin.prior[0].delegate);
  assert.equal(sha256(previous), "80cd1f74ea7be24a7c6da01e2c37be00503f6f214bc474b9f72524983eb24ff3",
    "Resolver changed. Reverify the output against the stock archive.");
  const to = guardExplicitTarget(previous);
  const targetGuard = {from:previous,to};
  const priorHost = mobileHost(pin.managedHost);
  const v0174Host = priorHost + "\n/* T3 Orchestrator quota continuation */\n";
  const host = delegationHost(v0174Host);
  const priorRuntime = "d50fb902f3f719a56a99b6f8970f05833197ee4bb33b6a030b12494cfc1f59ce";
  const menuEdits = mobileMenuEdits();
  const policyEdits = mcpPolicyEdits();
  const upgrade = [{from:pin.managedHost,to:host},surfaceEdit(),...menuEdits,...policyEdits];
  const extras = [
    {
      key:"apps/server/dist/mcpInjection-tIoH7Ume.mjs",
      before:"93871fb1ce42b42eb7ffe9bbfc9a10ed01b7b1e27b89eff72e225cbccc42be15",
      after:"32878d0f4c1c32576a05724d8f91de872775edb688c24edf0ac402cdffb12947",
      edits:piEdits(),
    },
    {
      key:"apps/server/dist/adapter-CbTLqDU_.mjs",
      before:"f1435d14152ccf3619b939199269f6aa012bc33a8e0587e54e8e1fe655e7af19",
      after:"352863227af26ee25dcee4f03d4ffa2ab8c3a1d09f2903ea4e8fa065a162d58c",
      edits:openCode2Edits(),
    },
    {
      key:"apps/server/dist/adapter-DQe2_z6Z.mjs",
      before:"6213bdba187fad8cf77457a77c5d8ac5b086ca27c4d76f66dc7d1cc4ede324a0",
      after:"8ce9a3dd5560683e4d33839adc751fb71b6b7e1ce61a1766fa97c3b27029d282",
      edits:openCode1Edits(),
    },
    {
      key:"apps/server/dist/adapter-BHqntHTL.mjs",
      before:"3029a7696adf1fb3d6f5a8bb1ba8b45327d941c487358defb207f39c86986a4e",
      after:"c99a28e575d20ca7acc72428d4acb184e53d1d7d912dbd0b0b025da5d45b5b3d",
      edits:acpEdits(),
    },
  ];
  return {
    t3Version: pin.t3Version, key: pin.key, before: pin.before,
    after: "4824bbb0f45a5a049a68c66c77a5d312965f4d16288a327d56c59a768b138427",
    edits: [{from:pin.stockDelegate,to}, {from:pin.stockHost,to:host},surfaceEdit(),...menuEdits,...policyEdits],
    upgrades: [
      {before:"b9a8040791b0fd377cf6925a1d9049b7d7f8457256a1ec47cddf7a431c4854fc",
        edits:[targetGuard], keepRuntime:true, extrasBefore:Object.fromEntries(extras.map(extra => [extra.key,extra.after]))},
      {before:"279a5290b138f0647c6c20688a2df23735581dd74aa45f347d1746737c967d4b",
        edits:[targetGuard,{from:v0174Host,to:host},...policyEdits], keepRuntime:true},
      {before:"773d8ec5e793cb5fbaaf2efc78da826e26938b44404ed376eab0af893b45755a",
        edits:[targetGuard,{from:priorHost,to:host},...policyEdits], runtimeBefore:priorRuntime},
      {before:"5b9e03645b3ad6458c1f74e840548bcb8036bdff344b0e3772019ee44a3878f7",
        edits:[targetGuard,...menuEdits,{from:priorHost,to:host},...policyEdits], runtimeBefore:priorRuntime},
      {before:pin.after, edits:[targetGuard,...upgrade]},
      ...pin.prior.map(({before,delegate}) => ({before,edits:[{from:delegate,to},...upgrade]})),
    ],
    runtime: {
      key:"apps/server/dist/runtimeLayer-DqZL6Unq.mjs",
      before:"ead3df61f8e4a7d4298fb746695d51a591b0b826dd50d63a680e5c525bdb1081",
      after:"8e19d7f50302bb200c179546a5c57ef208a186ff68e88112aa6bfa3df367ef43",
      edits:[...runtimeEdits(), ...quotaEdits()],
      upgrades:[{before:priorRuntime, edits:quotaEdits()}],
    },
    extras,
  };
}

function apply(code, edits) {
  for (const {from,to} of edits) {
    assert(code.includes(from) && code.indexOf(from) === code.lastIndexOf(from), "Expected one patch anchor");
    code = code.replace(from, () => to);
  }
  return code;
}

function verifyArchive(file, patch) {
  const archive = readAsar(file);
  const runtime = archive.read(patch.runtime.key);
  assert.equal(sha256(runtime), patch.runtime.before);
  const output = apply(runtime.toString(), patch.runtime.edits);
  assert.equal(sha256(output), patch.runtime.after);
  checkModuleSyntax(Buffer.from(output), patch.runtime.key);
  for (const upgrade of patch.runtime.upgrades) {
    const prior = apply(output, upgrade.edits.map(({from,to}) => ({from:to,to:from})));
    assert.equal(sha256(prior), upgrade.before);
    assert.equal(apply(prior, upgrade.edits), output);
  }
  const stock = archive.read(patch.key).toString("utf8");
  assert.equal(sha256(stock), patch.before, "Provide a verified pre-hook T3EX archive");
  const expected = apply(stock, patch.edits);
  assert.equal(sha256(expected), patch.after);
  checkModuleSyntax(Buffer.from(expected), patch.key);
  for (const upgrade of patch.upgrades) {
    const prior = apply(expected, upgrade.edits.map(({from,to}) => ({from:to,to:from})));
    assert.equal(sha256(prior), upgrade.before);
    assert.equal(apply(prior, upgrade.edits), expected);
  }
  for (const extra of patch.extras ?? []) {
    const raw = archive.read(extra.key);
    assert.equal(sha256(raw), extra.before, `Unexpected stock hash for ${extra.key}`);
    const patched = apply(raw.toString("utf8"), extra.edits);
    assert.equal(sha256(patched), extra.after, `Unexpected patched hash for ${extra.key}`);
    checkModuleSyntax(Buffer.from(patched), extra.key);
  }
}

function build(archive) {
  const patch = makePatch();
  const patch018 = makePatch018(patch);
  if (archive) {
    const files = readAsar(archive);
    const target = [patch, patch018].find(candidate =>
      files.files.has(candidate.key) && sha256(files.read(candidate.key)) === candidate.before);
    assert(target, "Provide a verified pre-hook T3EX 0.1.17 or 0.1.18 archive");
    verifyArchive(archive, target);
  }
  const helpers = read("tools/t3ex/asar.cjs").split("// BEGIN ASAR HELPERS\n")[1].split("// END ASAR HELPERS")[0];
  const server = [
    "// Generated by npm run prepare:github. Edit tools/server-entry.mjs and the build inputs.",
    read("tools/patcher.mjs"), helpers,
    "const HOOK_PATCH = " + JSON.stringify(patch) + ";",
    "const HOOK_PATCHES = [HOOK_PATCH, " + JSON.stringify(patch018) + "];",
    "const HOOK_HELPER = " + JSON.stringify(read("tools/install-hook.ps1")) + ";",
    "const HOOK_LAUNCHER = " + JSON.stringify(read("tools/launch-hook.ps1")) + ";",
    "const HOOK_POSIX = " + JSON.stringify(read("tools/install-hook-posix.cjs")) + ";",
    "const ROLE_HOOK = " + JSON.stringify(read("tools/role-hook.cjs")) + ";",
    read("tools/role-hook-host.mjs").replace("export { roleHooks };", ""),
    read("routing.js"), read("tools/mobile.mjs"), read("tools/server-entry.mjs"),
    "/*\n" + read("tools/t3ex/LICENSE") + "*/",
  ].join("\n");
  checkModuleSyntax(Buffer.from(server), "packaged server.mjs");
  const out = path.join(project, "dist/package");
  fs.mkdirSync(out,{recursive:true});
  const manifest = JSON.parse(read("plugin.json"));
  assert.equal(manifest.version, JSON.parse(read("package.json")).version);
  for (const file of ["plugin.json", ...manifest.entries.web, ...manifest.entries.styles])
    fs.writeFileSync(path.join(out,file), read(file));
  fs.writeFileSync(path.join(out,manifest.entries.server),server);
}

if (require.main === module) {
  const syncGithub = process.argv[2] === "--sync-github";
  build(process.argv[syncGithub ? 3 : 2]);
  if (syncGithub) {
    const { entries } = JSON.parse(read("plugin.json"));
    fs.copyFileSync(path.join(project, "dist/package", entries.server), path.join(project, entries.server));
  }
}
module.exports = { makePatch, verifyArchive };
