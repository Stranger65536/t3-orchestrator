"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const readline = require("node:readline/promises");
const file = process.argv[2];
let job = JSON.parse(fs.readFileSync(file, "utf8"));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mac = process.platform === "darwin";
let step = "prepare";
let swapped = false;
let closed = false;

function current() {
  return !job.token || JSON.parse(fs.readFileSync(job.activePlan, "utf8")).token === job.token;
}

function show(message, color = 36) {
  process.stdout.write(
    (process.stdout.isTTY ? "\x1b[" + color + "m" : "") + message + (process.stdout.isTTY ? "\x1b[0m" : "") + "\n"
  );
}

function report(state, message) {
  if (!current()) throw new Error("This installer attempt was superseded.");
  const temp = job.status + ".worker";
  fs.writeFileSync(temp, JSON.stringify({ state, message, step, workerStarted: true }), { mode: 0o600 });
  fs.renameSync(temp, job.status);
  show(message, state === "error" ? 31 : 36);
}

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function running(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === "ESRCH") return false;
    throw e;
  }
}

async function waitForExit(pid, ms) {
  const deadline = Date.now() + ms;
  while (running(pid) && Date.now() < deadline) await pause(250);
  if (running(pid)) throw new Error("T3EX or its backend did not exit before the timeout.");
}

function run(command, args) {
  return execFileSync(command, args, { encoding: "utf8", timeout: 45000 }).trim();
}

async function openApp() {
  const command = mac ? "/usr/bin/open" : job.app;
  const args = mac ? [job.bundle] : [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const proc = spawn(command, args, { stdio: "ignore", detached: true, env });
  await new Promise((resolve, reject) => {
    proc.once("spawn", resolve);
    proc.once("error", reject);
  });
  proc.unref();
}

function sign() {
  run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", job.bundle]);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", job.bundle]);
}

async function install() {
  if (!current()) return;
  show("T3 Orchestrator installer");
  report("scheduled", "[1/5] Preparing and verifying the archive.");
  if (job.moduleUrl) {
    const bundled = await import(job.moduleUrl);
    await bundled.prepareExternalArchive(file);
    job = JSON.parse(fs.readFileSync(file, "utf8"));
  }
  show("[1/5] Archive staged and verified.", 32);
  step = "launch";
  report("scheduled", "[2/5] Verifying the staged archive.");
  if ((await digest(job.stage)) !== job.stagedHash) throw new Error("The staged archive failed verification.");
  if (!job.offline) {
    step = "close";
    report("scheduled", "[3/5] Closing T3EX and waiting for its backend.");
    if (mac) {
      run("/usr/bin/codesign", ["--verify", "--deep", "--strict", job.bundle]);
      const main = run("/bin/ps", ["-p", String(job.desktopPid), "-o", "comm="]);
      if (main !== job.executable)
        throw new Error("Could not confirm the T3EX desktop process. Launch T3EX normally and retry.");
      run("/usr/bin/osascript", ["-e", 'tell application id "local.t3-extensions.app" to quit']);
    } else {
      if (fs.realpathSync("/proc/" + job.desktopPid + "/exe") !== job.executable) {
        throw new Error("Could not confirm the T3EX desktop process. Launch T3EX normally and retry.");
      }
      process.kill(job.desktopPid, "SIGTERM");
    }
    await waitForExit(job.desktopPid, 25000);
    closed = true;
    await waitForExit(job.backendPid, 15000);
  }
  step = "replace";
  report("scheduled", "[4/5] Replacing the archive and saving a rollback copy.");
  if ((await digest(job.archive)) !== job.originalHash) throw new Error("T3EX changed after verification.");
  if (mac) fs.copyFileSync(job.plist, job.backup + ".plist", fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(job.archive, job.backup, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(job.stage, fs.statSync(job.archive).mode & 0o777);
  fs.renameSync(job.stage, job.archive);
  swapped = true;
  if ((await digest(job.archive)) !== job.stagedHash) throw new Error("The installed archive failed verification.");
  if (mac) {
    run("/usr/libexec/PlistBuddy", [
      "-c",
      "Set :ElectronAsarIntegrity:Resources/app.asar:hash " + job.headerHash,
      job.plist,
    ]);
    sign();
  }
  step = "verify";
  report("installed", "[5/5] Restarting T3EX to verify the preset.");
  if (job.offline) return;
  await openApp();
  const deadline = Date.now() + 35000;
  do {
    await pause(600);
    const result = JSON.parse(fs.readFileSync(job.status, "utf8"));
    if (result.state === "ready") {
      show(result.message, 32);
      return;
    }
    if (result.state === "error") {
      show(result.message, 31);
      return;
    }
  } while (Date.now() < deadline);
  show("Archive replaced. T3EX has not confirmed the result yet.", 33);
}

install()
  .catch(async (error) => {
    let message = error.message;
    if (swapped) {
      try {
        if ((await digest(job.backup)) !== job.originalHash) throw new Error("Backup verification failed.");
        fs.renameSync(job.backup, job.archive);
        if (mac) {
          fs.renameSync(job.backup + ".plist", job.plist);
          sign();
        }
      } catch (rollback) {
        message += " Rollback needs attention. " + rollback.message;
      }
    }
    if (current()) report("error", message);
    if (closed) await openApp().catch((e) => show(e.message, 31));
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.rmSync(job.stage, { force: true });
    if (job.token) fs.rmSync(file, { force: true });
    if (!job.offline && process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        await rl.question("Press Enter to close this window.");
      } finally {
        rl.close();
      }
    }
  });
