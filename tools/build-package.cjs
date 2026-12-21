"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { readAsar, sha256, checkModuleSyntax } = require("./t3ex/asar.cjs");
const { upgradeResolver } = require("./resolver.cjs");
const pin = require("./t3ex/inputs.json");
const project = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(project, file), "utf8").replaceAll("\r\n", "\n");

function makePatch() {
  assert.equal(sha256(JSON.stringify(pin)), "90cdde3a8be8b7f0405e350a8b9e725d8983aff6bf60370fbb9ad7abe06b2557",
    "Verify all T3EX input fingerprints before updating the release pin");
  const to = upgradeResolver(pin.prior[0].delegate);
  assert.equal(sha256(to), "80cd1f74ea7be24a7c6da01e2c37be00503f6f214bc474b9f72524983eb24ff3",
    "Resolver changed. Reverify the output against the stock archive.");
  return {
    t3Version: pin.t3Version, key: pin.key, before: pin.before, after: pin.after,
    edits: [{from:pin.stockDelegate,to}, {from:pin.stockHost,to:pin.managedHost}],
    upgrades: pin.prior.map(({before,delegate}) => ({before,edits:[{from:delegate,to}]})),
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
  const stock = readAsar(file).read(patch.key).toString("utf8");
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
    read("server.mjs"),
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
