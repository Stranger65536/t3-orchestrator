"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { readAsar, sha256, checkModuleSyntax } = require("./t3ex/asar.cjs");
const { upgradeResolver } = require("./resolver.cjs");
const { runtimeEdits } = require("./mobile-hook.cjs");
const { mobileMenuEdits } = require("./mobile-menu.cjs");
const { mobileHost, surfaceEdit } = require("./mobile-host.cjs");
const pin = require("./t3ex/inputs.json");
const project = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(project, file), "utf8").replaceAll("\r\n", "\n");

function makePatch() {
  assert.equal(sha256(JSON.stringify(pin)), "90cdde3a8be8b7f0405e350a8b9e725d8983aff6bf60370fbb9ad7abe06b2557",
    "Verify all T3EX input fingerprints before updating the release pin");
  const to = upgradeResolver(pin.prior[0].delegate);
  assert.equal(sha256(to), "80cd1f74ea7be24a7c6da01e2c37be00503f6f214bc474b9f72524983eb24ff3",
    "Resolver changed. Reverify the output against the stock archive.");
  const host = mobileHost(pin.managedHost);
  const menuEdits = mobileMenuEdits();
  const upgrade = [{from:pin.managedHost,to:host},surfaceEdit(),...menuEdits];
  return {
    t3Version: pin.t3Version, key: pin.key, before: pin.before,
    after: "773d8ec5e793cb5fbaaf2efc78da826e26938b44404ed376eab0af893b45755a",
    edits: [{from:pin.stockDelegate,to}, {from:pin.stockHost,to:host},surfaceEdit(),...menuEdits],
    upgrades: [
      {before:"5b9e03645b3ad6458c1f74e840548bcb8036bdff344b0e3772019ee44a3878f7", edits:menuEdits, keepRuntime:true},
      {before:pin.after, edits:upgrade},
      ...pin.prior.map(({before,delegate}) => ({before,edits:[{from:delegate,to},...upgrade]})),
    ],
    runtime: {
      key:"apps/server/dist/runtimeLayer-DqZL6Unq.mjs",
      before:"ead3df61f8e4a7d4298fb746695d51a591b0b826dd50d63a680e5c525bdb1081",
      after:"d50fb902f3f719a56a99b6f8970f05833197ee4bb33b6a030b12494cfc1f59ce",
      edits:runtimeEdits(),
    },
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
}

function build(archive) {
  const patch = makePatch();
  if (archive) verifyArchive(archive, patch);
  const helpers = read("tools/t3ex/asar.cjs").split("// BEGIN ASAR HELPERS\n")[1].split("// END ASAR HELPERS")[0];
  const server = [
    read("tools/patcher.mjs"), helpers,
    "const HOOK_PATCH = " + JSON.stringify(patch) + ";",
    "const HOOK_HELPER = " + JSON.stringify(read("tools/install-hook.ps1")) + ";",
    "const HOOK_LAUNCHER = " + JSON.stringify(read("tools/launch-hook.ps1")) + ";",
    "const HOOK_POSIX = " + JSON.stringify(read("tools/install-hook-posix.cjs")) + ";",
    read("routing.js"), read("tools/mobile.mjs"), read("server.mjs"),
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

if (require.main === module) build(process.argv[2]);
module.exports = { makePatch, verifyArchive };
