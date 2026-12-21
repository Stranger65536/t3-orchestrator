const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const digest = text => createHash("sha256").update(text).digest("hex");

for (const windows of process.platform === "win32" ? [true,false] : [false]) {
  test((windows ? "PowerShell" : "POSIX") + " installer verifies Unicode paths, interruption and restore", t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "t3-\u6771\u4eac-"));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const archive = path.join(root,"app.asar"), stage = archive+".pending";
    const status = path.join(root,"status.json"), file = path.join(root,"launch.json");
    const run = (before, after, label) => {
      fs.writeFileSync(file, JSON.stringify({offline:true, archive, stage, status,
        backup:archive+"."+label,originalHash:digest(before),stagedHash:digest(after)}));
      const proc = windows ? spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-File",
        path.join(__dirname,"../tools/install-hook.ps1"), file], {encoding:"utf8"}) :
        spawnSync(process.execPath,[path.join(__dirname,"../tools/install-hook-posix.cjs"),file],{encoding:"utf8"});
      assert.ok(fs.existsSync(status), proc.stderr);
      return JSON.parse(fs.readFileSync(status)).state;
    };
    fs.writeFileSync(archive,"stock");
    fs.writeFileSync(stage,"interrupted");
    assert.equal(run("stock","new","failed"),"error");
    assert.equal(fs.readFileSync(archive,"utf8"),"stock");
    fs.writeFileSync(stage,"new");
    assert.equal(run("stock","new","first"),"installed");
    fs.copyFileSync(archive+".first",stage);
    assert.equal(run("new","stock","second"),"installed");
    assert.equal(fs.readFileSync(archive,"utf8"),"stock");
    assert.equal(fs.readFileSync(archive+".second","utf8"),"new");
  });
}
