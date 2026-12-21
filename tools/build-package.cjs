"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const project = path.resolve(__dirname, "..");
const host = path.resolve(project, "../t3code-extensions");
const { readAsar, findOne, sha256, checkModuleSyntax } = require(path.join(host, "lib/asar.cjs"));
const { serverPatch } = require(path.join(host, "lib/patch-server.cjs"));
const official = path.join(process.env.LOCALAPPDATA, "Programs/t3code/resources/server.asar");
const installed = path.join(process.env.LOCALAPPDATA, "Programs/T3 Code Extensions/resources/server.asar");
const baseline = process.argv[2] || installed;
const beforeHash = "4d54248f97fef93bf65de5536e1043ed13d0b4bc8b20b0a4bff77f25579c7cbd";
const base = readAsar(baseline);
const stock = readAsar(official);
const key = findOne(stock, serverPatch.targetRegex, serverPatch.label);
const original = stock.read(key);
assert.equal(sha256(original), serverPatch.originalHash, "Expected the official T3 Code 0.1.17 backend.");
const current = base.read(key);
const legacy = serverPatch.apply(original.toString("utf8"));
const { upgradeResolver } = require("./resolver.cjs");
const after = upgradeResolver(legacy);
checkModuleSyntax(Buffer.from(after), key);
const installedCode = current.toString("utf8");
const afterHash = sha256(after);
let patch;
if (sha256(current) === beforeHash) {
  const region = (text, start, end) => {
    const a = text.indexOf(start);
    const b = text.indexOf(end, a);
    assert(a >= 0 && b > a, "Missing backend patch anchors.");
    return text.slice(a, b);
  };
  const regions = [
    ["delegateTask:U(`OrchestratorMcpService.delegateTask`)", "taskStatus:U(`OrchestratorMcpService.taskStatus`)"],
    ["/* T3X_SERVER_HOST_V1 */", "globalThis.__t3xServer ??="],
  ];
  const edits = regions.map(([start, end]) => ({
    from: region(installedCode, start, end),
    to: region(after, start, end),
  }));
  assert.equal(
    edits.reduce((code, edit) => code.replace(edit.from, () => edit.to), installedCode),
    after
  );
  patch = { t3Version: "0.1.17", key, before: beforeHash, after: afterHash, edits };
} else {
  // Once this machine is patched, use its verified rollback archive as the input.
  throw new Error("Pass the verified pre-patch T3EX server.asar backup as the first argument.");
}

const priorHash = "86ac9f5b72597331503d029f2cdaf731fe0b4bb998096fc87323a16f8de8a8ac";
const anchor = "delegateTask:U(`OrchestratorMcpService.delegateTask`)";
const end = "taskStatus:U(`OrchestratorMcpService.taskStatus`)";
const section = (code) => code.slice(code.indexOf(anchor), code.indexOf(end, code.indexOf(anchor)));
patch.upgrades = [{ before: sha256(legacy), edits: [{from:section(legacy),to:section(after)}] }];
const existing = [
  installed,
  ...fs
    .readdirSync(path.dirname(installed))
    .filter((name) => /^server\.asar\.t3-orchestrator-.*\.backup$/.test(name))
    .map((name) => path.join(path.dirname(installed), name)),
];
for (const file of existing) {
  const previous = readAsar(file).read(key);
  if (sha256(previous) !== priorHash) continue;
  const text = previous.toString("utf8");
  const anchor = "delegateTask:U(`OrchestratorMcpService.delegateTask`)";
  const end = "taskStatus:U(`OrchestratorMcpService.taskStatus`)";
  const section = (code) => code.slice(code.indexOf(anchor), code.indexOf(end, code.indexOf(anchor)));
  const edits = [{ from: section(text), to: section(after) }];
  assert.equal(
    text.replace(edits[0].from, () => edits[0].to),
    after
  );
  patch.upgrades.push({ before: priorHash, edits });
  break;
}
const archiveSource = fs.readFileSync(path.join(host, "lib/asar.cjs"), "utf8");
const helpers = archiveSource.slice(
  archiveSource.indexOf("const BLOCK_SIZE"),
  archiveSource.indexOf("/** 用 node --check")
);
const patcher = fs.readFileSync(path.join(__dirname, "patcher.mjs"), "utf8");
const worker = fs.readFileSync(path.join(__dirname, "install-hook.ps1"), "utf8");
const launcher = fs.readFileSync(path.join(__dirname, "launch-hook.ps1"), "utf8");
const posix = fs.readFileSync(path.join(__dirname, "install-hook-posix.cjs"), "utf8");
const server = fs.readFileSync(path.join(project, "server.mjs"), "utf8");
const out = path.join(project, "dist", "package");
fs.mkdirSync(out, { recursive: true });
for (const file of ["plugin.json", "routing.js", "composer.js", "menus.js", "settings.js", "web.js", "styles.css"]) {
  fs.copyFileSync(path.join(project, file), path.join(out, file));
}
const moduleSource = [
  patcher,
  helpers,
  "const HOOK_PATCH = " + JSON.stringify(patch) + ";",
  "const HOOK_HELPER = " + JSON.stringify(worker) + ";",
  "const HOOK_LAUNCHER = " + JSON.stringify(launcher) + ";",
  "const HOOK_POSIX = " + JSON.stringify(posix) + ";",
  server,
]
  .join("\n")
  .replaceAll("\r\n", "\n");
checkModuleSyntax(Buffer.from(moduleSource), "packaged server.mjs");
fs.writeFileSync(path.join(out, "server.mjs"), moduleSource);
console.log("Built verified patch package in dist/package.");
