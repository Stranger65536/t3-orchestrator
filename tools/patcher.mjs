import nodeFs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import os from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { Worker } from "node:worker_threads";

// Electron treats .asar paths as virtual directories in its regular fs module.
// Use the physical archive for both compatibility checks and the staging worker.
const fs = process.versions.electron ? createRequire(import.meta.url)("original-fs") : nodeFs;
const fsp = fs.promises;

async function archiveHash(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function readJson(file) {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writeJson(file, value) {
  const next = file + "." + randomUUID();
  try {
    await fsp.writeFile(next, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    await fsp.rename(next, file);
  } finally {
    await fsp.rm(next, { force: true });
  }
}

// Read only the targeted ASAR entry for each Settings compatibility check.
async function readHookTarget(file, key) {
  const fd = await fsp.open(file, "r");
  try {
    const stat = await fd.stat();
    const prefix = Buffer.alloc(16);
    if ((await fd.read(prefix, 0, 16, 0)).bytesRead !== 16 || prefix.readUInt32LE(0) !== 4)
      throw new Error("Invalid T3EX archive.");
    const headerSize = prefix.readUInt32LE(4);
    const jsonSize = prefix.readUInt32LE(12);
    if (
      jsonSize > 16 * 1024 * 1024 ||
      headerSize !== 8 + Math.ceil(jsonSize / 4) * 4 ||
      prefix.readUInt32LE(8) !== headerSize - 4 ||
      8 + headerSize > stat.size
    )
      throw new Error("Invalid T3EX archive header.");
    const bytes = Buffer.alloc(jsonSize);
    if ((await fd.read(bytes, 0, jsonSize, 16)).bytesRead !== jsonSize)
      throw new Error("Incomplete T3EX archive header.");
    let entry = JSON.parse(bytes);
    for (const segment of key.split("/")) entry = entry?.files?.[segment];
    const offset = Number(entry?.offset);
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(entry?.size) ||
      entry.size < 0 ||
      entry.size > 16 * 1024 * 1024 ||
      8 + headerSize + offset + entry.size > stat.size ||
      entry.unpacked
    ) {
      throw new Error("The installed T3EX backend does not match the supported layout.");
    }
    const body = Buffer.alloc(entry.size);
    if ((await fd.read(body, 0, body.length, 8 + headerSize + offset)).bytesRead !== body.length)
      throw new Error("Incomplete T3EX backend.");
    return body;
  } finally {
    await fd.close();
  }
}

async function verifiedDigest(file, patch) {
  const digest = sha256(await readHookTarget(file, patch.key));
  if (patch.runtime) {
    const upgrade = patch.upgrades?.find(upgrade => upgrade.before === digest);
    const expected = digest === patch.after || upgrade?.keepRuntime
      ? patch.runtime.after : upgrade?.runtimeBefore ?? patch.runtime.before;
    if (sha256(await readHookTarget(file, patch.runtime.key)) !== expected)
      throw new Error("The T3EX runtime does not match the expected hook version.");
  }
  if (patch.extras?.length) {
    const upgrade = patch.upgrades?.find(upgrade => upgrade.before === digest);
    for (const extra of patch.extras) {
      const expected = digest === patch.after
        ? extra.after
        : upgrade?.extrasBefore?.[extra.key] ?? extra.before;
      if (sha256(await readHookTarget(file, extra.key)) !== expected)
        throw new Error(`The T3EX module ${extra.key} does not match the expected hook version.`);
    }
  }
  return digest;
}

export async function stageHookArchive({ archive, stage, patch }) {
  const originalHash = await archiveHash(archive);
  const asar = readAsar(archive);
  const digest = await verifiedDigest(archive, patch);
  const upgrade = patch.upgrades?.find(upgrade => upgrade.before === digest);
  const keepRuntime = Boolean(upgrade?.keepRuntime);
  const replacements = new Map([[patch.key, patchEntry(asar.read(patch.key), patch)]]);
  if (patch.runtime && !keepRuntime)
    replacements.set(patch.runtime.key, patchEntry(asar.read(patch.runtime.key), patch.runtime));
  for (const extra of patch.extras ?? []) {
    if (upgrade?.extrasBefore?.[extra.key] === extra.after) continue;
    replacements.set(extra.key, patchEntry(asar.read(extra.key), extra));
  }
  function patchEntry(original, patch) {
    const digest = sha256(original);
    const edits = digest === patch.before ? patch.edits : patch.upgrades?.find(u => digest === u.before)?.edits;
    if (!edits) throw new Error("This T3EX backend build is not supported by the patcher.");
    let code = original.toString("utf8");
    for (const edit of edits) {
      const at = code.indexOf(edit.from);
      if (at < 0 || code.indexOf(edit.from, at + edit.from.length) >= 0)
        throw new Error("A patch anchor did not match the installed backend.");
      code = code.slice(0, at) + edit.to + code.slice(at + edit.from.length);
    }
    const patched = Buffer.from(code);
    if (sha256(patched) !== patch.after) throw new Error("The replacement backend failed verification.");
    return patched;
  }
  // Reserve a unique sibling of the archive on the same volume for atomic replacement.
  fs.closeSync(fs.openSync(stage, "wx", 0o600));
  try {
    const headerHash = writeAsar(asar, replacements, stage);
    if (
      (await verifiedDigest(stage, patch)) !== patch.after ||
      (await archiveHash(archive)) !== originalHash
    ) {
      throw new Error("The installed archive changed while preparing the hook.");
    }
    return { originalHash, stagedHash: await archiveHash(stage), headerHash };
  } catch (error) {
    await fsp.rm(stage, { force: true });
    throw error;
  }
}

export async function prepareExternalArchive(planFile) {
  const job = await readJson(planFile);
  if (!job || (await readJson(job.activePlan))?.token !== job.token)
    throw new Error("This installer attempt was superseded.");
  const patch = patchForVersion(HOOK_PATCHES, job.t3Version ?? "0.1.17");
  let hashes;
  if (job.operation === "restore") {
    if (
      (await verifiedDigest(job.archive, patch)) !== patch.after ||
      (await verifiedDigest(job.restoreSource, patch)) !== patch.before
    ) {
      throw new Error("The installed hook or pre-hook backup changed. Restore was stopped.");
    }
    const originalHash = await archiveHash(job.archive);
    const expected = await archiveHash(job.restoreSource);
    if (job.restoreHash && expected !== job.restoreHash) throw new Error("The pre-hook backup failed verification.");
    if (!job.restoreHash) {
      // Historical backups have no recorded archive digest. Check every other entry
      // against the live archive before trusting the replacement.
      const installed = readAsar(job.archive);
      const saved = readAsar(job.restoreSource);
      const patchedKeys = new Set([patch.key, patch.runtime?.key, ...(patch.extras ?? []).map(extra => extra.key)].filter(Boolean));
      if (
        installed.files.size !== saved.files.size ||
        [...installed.files.keys()].some(
          (key) => !saved.files.has(key) || (!patchedKeys.has(key) && !installed.read(key).equals(saved.read(key)))
        )
      ) {
        throw new Error("The historical backup differs outside the hook module.");
      }
    }
    await fsp.copyFile(job.restoreSource, job.stage, fs.constants.COPYFILE_EXCL);
    const stagedHash = await archiveHash(job.stage);
    if (stagedHash !== expected || (await archiveHash(job.archive)) !== originalHash)
      throw new Error("The archive changed during restore preparation.");
    hashes = { originalHash, stagedHash, headerHash: sha256(readAsar(job.stage).headerJson) };
  } else {
    hashes = await stageHookArchive({ archive: job.archive, stage: job.stage, patch });
  }
  if ((await readJson(job.activePlan))?.token !== job.token)
    throw new Error("This installer attempt was superseded during preparation.");
  const prepared = { ...job, ...hashes };
  // A separate receipt survives later jobs and uninstalling the extension.
  // Publish it before either worker is allowed to touch the installed archive.
  await writeJson(job.backup + ".receipt.json", {
    name: path.basename(job.backup), sha256: hashes.originalHash,
  });
  await writeJson(job.activePlan, prepared);
  await writeJson(planFile, prepared);
}

function patchForVersion(patches, version) {
  const patch = patches.find(candidate => candidate.t3Version === version);
  if (!patch) throw new Error("The installed T3EX build is outside the supported patch target.");
  return patch;
}

function hookPatcher(t3x, patches, helperScript, launcherScript, posixScript) {
  const planPath = path.join(t3x.dataDir, "hook-install.json");
  const statusPath = path.join(t3x.dataDir, "hook-install-status.json");
  const logPath = path.join(t3x.dataDir, "hook-installer.log");
  let active;
  let finishing;
  async function localEnvironment(scope) {
    const parent = path.resolve(t3x.dataDir, "../../..");
    const local = (await fsp.readFile(path.join(parent, "environment-id"), "utf8")).trim();
    if (scope?.environmentId !== local) throw new Error("Open a local T3EX thread to install the hook.");
  }

  async function findTerminal() {
    const choices = [
      ["x-terminal-emulator", "-e"],
      ["gnome-terminal", "--"],
      ["konsole", "-e"],
      ["xterm", "-e"],
    ];
    for (const [name, separator] of choices) {
      for (const dir of ["/usr/bin", "/bin"]) {
        const executable = path.join(dir, name);
        try {
          await fsp.access(executable, fs.constants.X_OK);
          return { executable, separator };
        } catch (error) {
          if (!["ENOENT", "EACCES"].includes(error.code)) throw error;
        }
      }
    }
    throw new Error("No supported desktop terminal found. Install a terminal to display installation progress.");
  }

  async function identifyInstall(forInstall = true) {
    const platform = process.platform;
    let archive, bundle, plist, executable, terminal, t3Version;
    if (platform === "darwin") {
      bundle = path.join(os.homedir(), "Applications", "T3 Code Extensions.app");
      plist = path.join(bundle, "Contents", "Info.plist");
      const read = (key, format = "raw") =>
        execFileSync("/usr/bin/plutil", ["-extract", key, format, "-o", "-", plist], {
          encoding: "utf8",
          timeout: 5000,
        }).trim();
      t3Version = read("CFBundleShortVersionString");
      if (
        read("CFBundleIdentifier") !== "local.t3-extensions.app" ||
        !JSON.parse(read("ElectronAsarIntegrity", "json"))["Resources/app.asar"]
      ) {
        throw new Error("The installed macOS T3EX bundle is outside the supported patch target.");
      }
      const basename = read("CFBundleExecutable");
      if (path.basename(basename) !== basename) throw new Error("Invalid T3EX executable name.");
      executable = path.join(bundle, "Contents", "MacOS", basename);
      archive = path.join(bundle, "Contents", "Resources", "app.asar");
      if (forInstall) {
        await fsp.access(plist, fs.constants.W_OK);
        await fsp.access(path.dirname(bundle), fs.constants.W_OK);
      }
    } else {
      let root;
      if (platform === "win32" && process.arch === "x64" && process.env.LOCALAPPDATA) {
        root = path.join(process.env.LOCALAPPDATA, "Programs", "T3 Code Extensions");
        executable = path.join(root, "T3 Code Extensions.exe");
        archive = path.join(root, "resources", "server.asar");
      } else if (platform === "linux" && ["x64", "arm64"].includes(process.arch)) {
        const data = process.env.XDG_DATA_HOME?.trim();
        root = path.join(
          data && path.isAbsolute(data) ? data : path.join(os.homedir(), ".local", "share"),
          "t3code-extensions"
        );
        executable = path.join(root, "app", "t3code");
        archive = path.join(root, "app", "resources", "app.asar");
        if (forInstall) terminal = await findTerminal();
      } else throw new Error("This platform is outside the supported T3EX patch targets.");
      const marker = await readJson(path.join(root, "t3-extensions.json"));
      if (marker?.id !== "local.t3-extensions.app") {
        throw new Error("The installed T3EX build is outside the supported patch target.");
      }
      t3Version = marker.t3Version;
    }
    const patch = patchForVersion(patches, t3Version);
    const fold = (p) => (platform === "win32" ? p.toLowerCase() : p);
    if (
      !(await fsp.stat(executable)).isFile() ||
      (await fsp.lstat(archive)).isSymbolicLink() ||
      fold(await fsp.realpath(path.dirname(archive))) !== fold(path.dirname(archive))
    ) {
      throw new Error("The installed archive path is outside the supported patch target.");
    }
    if (forInstall) await fsp.access(path.dirname(archive), fs.constants.W_OK);
    return {
      archive,
      t3Version,
      executable,
      bundle,
      plist,
      terminal,
      desktopPid: process.ppid,
      digest: (await verifiedDigest(archive, patch)),
    };
  }

  async function openPosixInstaller(info, launchPlan) {
    const worker = path.join(t3x.dataDir, "install-hook.cjs");
    const command = path.join(t3x.dataDir, "Install T3 Orchestrator.command");
    const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
    await fsp.writeFile(worker, posixScript, { mode: 0o600 });
    const args = [info.executable, worker, launchPlan].map(quote).join(" ");
    await fsp.writeFile(command, "#!/bin/sh\nexec env ELECTRON_RUN_AS_NODE=1 " + args + "\n", { mode: 0o700 });
    const mac = process.platform === "darwin";
    const child = spawn(
      mac ? "/usr/bin/open" : info.terminal.executable,
      mac ? ["-a", "Terminal", command] : [info.terminal.separator, command],
      { detached: true, stdio: "ignore" }
    );
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    child.unref();
  }

  async function resume() {
    finishing ??= (async () => {
      const [job, previous] = await Promise.all([readJson(planPath), readJson(statusPath)]);
      if (previous?.state !== "installed" || !job) return;
      const patch = patchForVersion(patches, job.t3Version ?? "0.1.17");
      if (job.operation === "restore") {
        if (!t3x.delegation && (await verifiedDigest(job.archive, patch)) === patch.before) {
          await writeJson(statusPath, { state: "ready", step: "complete", message: "Stock T3EX archive restored." });
        } else {
          await writeJson(statusPath, {
            state: "error",
            step: "verify",
            message: "T3EX did not load the restored archive.",
          });
        }
        return;
      }
      if (t3x.delegation?.version !== 1) return;
      try {
        if (job.policy && !(await t3x.delegation.status(job.scope)).selection)
          await t3x.delegation.update({ ...job.scope, policy: job.policy });
        await writeJson(statusPath, {
          state: "ready",
          step: "complete",
          message: job.policy ? "Hook installed and preset applied." : "Hook installed.",
        });
      } catch (error) {
        await writeJson(statusPath, { state: "error", step: "verify", canSync: true, message: error.message });
      }
    })().finally(() => {
      finishing = null;
    });
    return finishing;
  }

  async function status(scope, checkingLaunch = false) {
    await localEnvironment(scope);
    await resume();
    const [job, previous] = await Promise.all([readJson(planPath), readJson(statusPath)]);
    let interruptedWorker = false;
    if (previous?.state === "scheduled" && previous.workerPid) {
      try {
        process.kill(previous.workerPid, 0);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
        interruptedWorker = true;
      }
    }
    const launchTimedOut = !previous?.workerStarted && Date.now() - job?.startedAt > 15000;
    if (previous?.state === "scheduled" && (!active || checkingLaunch) && (interruptedWorker || launchTimedOut)) {
      const interrupted = {
        state: "error",
        step: previous.step ?? "launch",
        message:
          previous.step === "confirm"
            ? "The installer window closed. Open the installer again."
            : previous.workerStarted
            ? "The installer stopped before completing this step. Retry installation."
            : "The desktop did not open the installer window. Retry installation.",
      };
      await writeJson(statusPath, interrupted);
      return { ...interrupted, canInstall: job?.operation === "install", canRestore: job?.operation === "restore" };
    }
    if (previous?.state === "scheduled") return previous;
    if (active && !checkingLaunch)
      return { state: "scheduled", step: "launch", message: "Opening the installer window." };
    if (t3x.delegation?.version === 1) {
      const info = await identifyInstall();
      const patch = patchForVersion(patches, info.t3Version);
      if (patch.upgrades.some(u => info.digest === u.before))
        return { state: "installable", canInstall: true, message: "Resolver update required." };
      if (info.digest !== patch.after)
        return { state: "unsupported", message: "Unrecognized resolver. Restore a supported T3EX build." };
      if (previous?.state === "error" && previous.canSync) return previous;
      const restoration = await restoreBackup(info);
      if (previous?.state === "error") return { ...previous, canRestore: Boolean(restoration) };
      return {
        state: "ready",
        step: previous?.state === "ready" ? previous.step : undefined,
        canRestore: Boolean(restoration),
        message: "Backend hook is available.",
      };
    }
    const info = await identifyInstall();
    const patch = patchForVersion(patches, info.t3Version);
    if (info.digest === patch.after)
      return {
        state: "error",
        message: "The hook is on disk but the backend did not load it. Restart T3EX and check again.",
      };
    if (info.digest !== patch.before)
      return { state: "unsupported", message: "This T3EX build is not supported by the in-place patcher." };
    if (previous?.state === "installed")
      return { state: "error", message: "The restarted backend did not load the installed hook." };
    return previous?.state === "error"
      ? { ...previous, canInstall: true }
      : {
          state: "installable",
          canInstall: true,
          step: previous?.state === "ready" ? previous.step : undefined,
          message: previous?.message === "Stock T3EX archive restored." ? previous.message : "Patch required.",
        };
  }

  async function restoreBackup(info) {
    const patch = patchForVersion(patches, info.t3Version);
    let legacy;
    const prior = await readJson(planPath);
    const base = info.bundle ? info.bundle + ".app-asar" : info.archive;
    const prefix = path.basename(base) + ".t3-orchestrator-";
    const folder = path.dirname(base);
    const entries = await fsp.readdir(folder, { withFileTypes: true });
    for (const entry of entries
      .filter((e) => e.isFile() && e.name.startsWith(prefix) && e.name.endsWith(".backup"))
      .reverse()) {
      const candidate = path.join(folder, entry.name);
      try {
        if ((await verifiedDigest(candidate, patch)) === patch.before) {
          const receipt = await readJson(candidate + ".receipt.json");
          if (receipt && (receipt.name !== entry.name || !/^[a-f0-9]{64}$/.test(receipt.sha256)))
            throw new Error("Invalid rollback receipt for " + entry.name);
          const hash = receipt?.sha256 ?? (prior?.backup === candidate ? prior.originalHash : null);
          if (hash) return { source: candidate, hash };
          legacy ??= { source: candidate, hash: null };
        }
      } catch (error) {
        if (!["ENOENT", "EACCES"].includes(error.code)) t3x.log(error.message);
      }
    }
    return legacy ?? null;
  }

  async function install({ scope, policy, operation }) {
    await localEnvironment(scope);
    if (operation !== "install" && operation !== "restore") throw new Error("Unknown archive operation.");
    if (active) throw new Error("An archive operation is already running.");
    const run = (async () => {
      if ((await status(scope, true)).state === "scheduled") throw new Error("An installer window is already open.");
      const info = await identifyInstall();
      const patch = patchForVersion(patches, info.t3Version);
      const expected = operation === "restore" ? patch.after : patch.before;
      if (info.digest !== expected && !(operation === "install" && patch.upgrades.some(u => info.digest === u.before)))
        throw new Error("The installed T3EX archive does not match this operation.");
      const restoration = operation === "restore" ? await restoreBackup(info) : null;
      if (operation === "restore" && !restoration) throw new Error("No verified pre-hook backup is available.");
      const suffix = ".t3-orchestrator-" + randomUUID();
      const base = info.bundle ? info.bundle + ".app-asar" : info.archive;
      const backup = base + suffix + ".backup";
      const stage = base + suffix + ".pending";
      const helper = path.join(t3x.dataDir, "install-hook.ps1");
      const launcher = path.join(t3x.dataDir, "launch-hook.ps1");
      const launchPlan = path.join(t3x.dataDir, "install" + suffix + ".json");
      let step = "prepare";
      try {
        await fsp.mkdir(t3x.dataDir, { recursive: true });
        await writeJson(statusPath, {
          state: "scheduled",
          step,
          message: "Preparing and verifying the patch archive.",
        });
        if (process.platform === "win32") {
          await fsp.writeFile(helper, helperScript, "utf8");
          await fsp.writeFile(launcher, launcherScript, "utf8");
        }
        const job = {
          token: suffix,
          activePlan: planPath,
          ...info,
          stage,
          backup,
          operation,
          restoreSource: restoration?.source,
          restoreHash: restoration?.hash,
          moduleUrl: import.meta.url,
          prepareFile: path.join(t3x.dataDir, "prepare-hook.cjs"),
          status: statusPath,
          backendPid: process.pid,
          startedAt: Date.now(),
          scope,
          policy,
        };
        await fsp.writeFile(
          job.prepareFile,
          "const p=process.argv[2];const j=require(p);import(j.moduleUrl).then(m=>m.prepareExternalArchive(p)).catch(e=>{console.error(e.message);process.exitCode=1;});"
        );
        await writeJson(planPath, job);
        await writeJson(launchPlan, job);
        step = "launch";
        await writeJson(statusPath, { state: "scheduled", step, message: "Opening the installer window." });
        if (process.platform !== "win32") {
          await openPosixInstaller(info, launchPlan);
          return;
        }
        const powerShell = path.join(
          process.env.SystemRoot,
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe"
        );
        const log = await fsp.open(logPath, "w");
        try {
          // PowerShell without a console can ignore -File when spawned detached. Start a hidden
          // bootstrap normally and let the Windows shell launch the worker outside T3EX.
          const child = spawn(
            powerShell,
            [
              "-NoProfile",
              "-NonInteractive",
              "-ExecutionPolicy",
              "RemoteSigned",
              "-File",
              launcher,
              helper,
              launchPlan,
            ],
            { detached: false, stdio: ["ignore", log.fd, log.fd], windowsHide: true }
          );
          child.once("exit", (code, signal) => {
            if (code === 0) return;
            void (async () => {
              const current = await readJson(statusPath);
              if (current?.state !== "scheduled" || (await readJson(planPath))?.token !== suffix) return;
              const logText = (await fsp.readFile(logPath, "utf8")).trim().slice(0, 400);
              await writeJson(statusPath, {
                state: "error",
                step: current.step,
                message: logText || "Windows installer exited before completing (exit " + (code ?? signal) + ").",
              });
              await fsp.rm(stage, { force: true });
            })().catch((error) => t3x.log(error.message));
          });
          await new Promise((resolve, reject) => {
            child.once("spawn", resolve);
            child.once("error", reject);
          });
          child.unref();
        } finally {
          await log.close();
        }
      } catch (error) {
        await fsp.rm(stage, { force: true });
        await writeJson(statusPath, { state: "error", step, message: error.message });
        throw error;
      }
    })();
    active = run;
    try {
      await run;
    } finally {
      active = null;
    }
    return await readJson(statusPath);
  }

  async function applied() {
    const previous = await readJson(statusPath);
    if (previous?.canSync) await writeJson(statusPath, { state: "ready", message: "Preset applied." });
  }

  let verified;
  async function compatible() {
    try {
      verified ??= identifyInstall(false).then((info) => info.digest === patchForVersion(patches, info.t3Version).after);
      const ok = await verified;
      if (!ok) verified = null;
      return ok;
    } catch {
      verified = null;
      return false;
    }
  }
  return { status, install, resume, applied, compatible };
}
