"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync, spawn } = require("node:child_process");
const readline = require("node:readline/promises");
const { TextDecoder } = require("node:util");
if (process.argv[2] === "--desktop-relaunch") {
  // This broker has its own session and no terminal handles. Launch context is
  // passed in memory, and the broker exits as soon as the desktop is started.
  process.once("message", ({ executable, launch }) => {
    const { argv0, args, env, cwd } = launch;
    const desktop = spawn(executable, args, { argv0, cwd, env, stdio: "ignore", detached: true });
    desktop.once("error", (error) => process.send({ error: error.message }, () => process.exit(1)));
    desktop.once("spawn", () => {
      desktop.unref();
      process.send({ pid: desktop.pid }, () => process.exit(0));
    });
  });
  return;
}

const file = process.argv[2];
let job = JSON.parse(fs.readFileSync(file, "utf8"));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mac = process.platform === "darwin";
let step = "launch";
let swapped = false;
let closed = false;
let restarted = false;
let restartDispatched = false;
let launch;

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
  fs.writeFileSync(temp, JSON.stringify({ state, message, step, workerStarted: true, workerPid: process.pid }), {
    mode: 0o600,
  });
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

function readMacLaunch(pid) {
  // KERN_PROCARGS2 returns argc, the executable path, padding, argv and envp.
  const bytes = execFileSync(
    "/usr/bin/ruby",
    [
      "-rfiddle",
      "-e",
      `
    call = Fiddle::Function.new(Fiddle::Handle::DEFAULT["sysctl"],
      [1, 4, 1, 1, 1, Fiddle::TYPE_SIZE_T], 4)
    mib = [1, 49, Integer(ARGV.fetch(0))].pack("i!*")
    argmax = Integer(IO.popen(["/usr/sbin/sysctl", "-n", "kern.argmax"], &:read))
    size = [argmax].pack("J")
    buffer = "\\0".b * argmax
    abort "Could not capture the macOS launch parameters." unless call.call(mib, 3, buffer, size, 0, 0) == 0
    STDOUT.binmode
    STDOUT.write(buffer.byteslice(0, size.unpack1("J")))
  `,
      String(pid),
    ],
    { timeout: 5000, maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }
  );
  const argc = bytes.readInt32LE(0);
  const end = bytes.indexOf(0, 4);
  if (argc < 1 || end < 4) throw new Error("macOS returned an incomplete T3EX launch.");
  let start = end + 1;
  while (bytes[start] === 0) start++;
  const items = splitLaunchBytes(bytes.subarray(start));
  if (items.length < argc) throw new Error("macOS returned an incomplete T3EX argument list.");
  const cwd = execFileSync("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn0"], { timeout: 5000 });
  const cwdField = splitLaunchBytes(cwd).find((item) => item.startsWith("n/"));
  return {
    executable: decodeLaunchBytes(bytes.subarray(4, end)),
    args: items.slice(0, argc),
    environment: items.slice(argc).filter(Boolean),
    cwd: cwdField?.slice(1),
  };
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const decodeLaunchBytes = (bytes) => decoder.decode(bytes);
function splitLaunchBytes(bytes) {
  const fields = decodeLaunchBytes(bytes).split("\0");
  if (fields.at(-1) === "") fields.pop();
  return fields;
}

function captureLaunch(pid) {
  const proc = "/proc/" + pid;
  const details = mac
    ? readMacLaunch(pid)
    : {
        executable: fs.realpathSync(proc + "/exe"),
        args: splitLaunchBytes(fs.readFileSync(proc + "/cmdline")),
        environment: splitLaunchBytes(fs.readFileSync(proc + "/environ")),
        cwd: fs.realpathSync(proc + "/cwd"),
      };
  if (details.executable !== job.executable || !details.args[0] || !details.cwd)
    throw new Error("Could not identify the running T3EX desktop launch.");
  const env = Object.create(null);
  for (const entry of details.environment) {
    const split = entry.indexOf("=");
    const name = entry.slice(0, split);
    if (split <= 0 || Object.hasOwn(env, name)) throw new Error("Could not reproduce the T3EX environment.");
    env[name] = entry.slice(split + 1);
  }
  const [argv0, ...args] = details.args;
  return { argv0, args, env, cwd: details.cwd };
}

async function openApp() {
  await new Promise((resolve, reject) => {
    const broker = spawn(process.execPath, [__filename, "--desktop-relaunch"], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      detached: true,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    let result;
    const timer = setTimeout(() => {
      if (broker.connected) broker.disconnect();
      reject(new Error("The desktop broker did not confirm the relaunch. The archive and backup were kept."));
    }, 15000);
    const fail = (error) => {
      clearTimeout(timer);
      reject(error);
    };
    broker.once("error", fail);
    broker.once("spawn", () => {
      restartDispatched = true;
      broker.send({ executable: job.executable, launch }, (error) => {
        if (error) fail(error);
      });
    });
    broker.once("message", (message) => {
      result = message;
    });
    broker.once("exit", () => {
      clearTimeout(timer);
      if (result?.pid) resolve();
      else if (result?.error) {
        restartDispatched = false;
        reject(new Error(result.error));
      } else reject(new Error("The desktop broker exited before confirming the relaunch."));
    });
  });
}

async function confirmOperation() {
  if (!process.stdin.isTTY) throw new Error("Open the installer in an interactive terminal.");
  step = "confirm";
  report("scheduled", "Waiting for confirmation in the installer terminal.");
  show("Operation: " + job.operation);
  show("Archive to replace: " + job.archive);
  if (job.restoreSource) show("Restore from: " + job.restoreSource);
  show("Backup to create: " + job.backup);
  if (mac) show("Metadata backup: " + job.backup + ".plist");
  show("Executable to restart: " + job.executable);
  show("Working directory: " + launch.cwd);
  show("1. Stage and verify the replacement archive.");
  show("2. Close T3EX and wait for its backend to exit.");
  show("3. Replace the archive and keep the previous one as a backup.");
  if (mac) show("   Update the bundle metadata, re-sign the bundle and verify the signature.");
  show("4. Relaunch with the captured arguments and environment, then verify the result.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question("Type YES to continue: ");
    if (answer !== "YES") return false;
    if (!current() || JSON.parse(fs.readFileSync(job.status, "utf8")).state !== "scheduled")
      throw new Error("This installer attempt was superseded. Open the installer again.");
    return true;
  } finally {
    rl.close();
  }
}

function sign() {
  run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", job.bundle]);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", job.bundle]);
}

async function install() {
  if (!current()) return;
  show("T3 Orchestrator installer");
  if (!job.offline) {
    launch = captureLaunch(job.desktopPid);
    if (!(await confirmOperation())) {
      report("cancelled", "Archive operation cancelled.");
      return;
    }
  }
  step = "prepare";
  report("scheduled", "[1/4] Preparing and verifying the archive.");
  if (job.moduleUrl) {
    const bundled = await import(job.moduleUrl);
    await bundled.prepareExternalArchive(file);
    job = JSON.parse(fs.readFileSync(file, "utf8"));
  }
  if ((await digest(job.stage)) !== job.stagedHash) throw new Error("The staged archive failed verification.");
  if (!job.offline) {
    step = "close";
    report("scheduled", "[2/4] Closing T3EX and waiting for its backend.");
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
  report("scheduled", "[3/4] Replacing the archive and saving a rollback copy.");
  if ((await digest(job.archive)) !== job.originalHash) throw new Error("T3EX changed after verification.");
  if (mac && !job.offline) fs.copyFileSync(job.plist, job.backup + ".plist", fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(job.archive, job.backup, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(job.stage, fs.statSync(job.archive).mode & 0o777);
  fs.renameSync(job.stage, job.archive);
  swapped = true;
  if ((await digest(job.archive)) !== job.stagedHash) throw new Error("The installed archive failed verification.");
  if (mac && !job.offline) {
    run("/usr/libexec/PlistBuddy", [
      "-c",
      "Set :ElectronAsarIntegrity:Resources/app.asar:hash " + job.headerHash,
      job.plist,
    ]);
    sign();
  }
  step = "verify";
  report("installed", "[4/4] Restarting T3EX with its captured launch settings.");
  if (job.offline) return;
  await openApp();
  restarted = true;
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
    if (swapped && !restarted && !restartDispatched) {
      try {
        if ((await digest(job.backup)) !== job.originalHash) throw new Error("Backup verification failed.");
        fs.renameSync(job.backup, job.archive);
        if (mac && !job.offline) {
          fs.renameSync(job.backup + ".plist", job.plist);
          sign();
        }
      } catch (rollback) {
        message += " Rollback needs attention. " + rollback.message;
      }
    }
    if (current()) report("error", message);
    if (closed && !restarted && !restartDispatched) await openApp().catch((e) => show(e.message, 31));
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
