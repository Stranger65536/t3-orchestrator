// Installs the role hook into provider configuration. Packaged into server.mjs, so
// every import uses its own name to avoid clashing with the other server sources.
import roleFs from "node:fs";
import rolePath from "node:path";
import roleOs from "node:os";
import { execFileSync as roleExec } from "node:child_process";
import { isDeepStrictEqual as roleSame } from "node:util";

const roleScriptName = "t3-orchestrator-role-hook.cjs";
const roleDrivers = {
  claudeAgent: {
    home: (env) => env.CLAUDE_CONFIG_DIR || rolePath.join(roleOs.homedir(), ".claude"),
    file: "settings.json",
    subagents: "Agent|Task",
  },
  codex: {
    home: (env) => env.CODEX_HOME || rolePath.join(roleOs.homedir(), ".codex"),
    file: "hooks.json",
    subagents: "spawn_agent|Agent",
  },
};

function roleNode() {
  try {
    roleExec("node", ["--version"], { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function roleHooks(t3x, script, { env = process.env, nodeAvailable = roleNode } = {}) {
  const scriptPath = rolePath.join(t3x.dataDir, roleScriptName);
  const serverDir = rolePath.resolve(t3x.dataDir, "../..");
  const slashes = (value) => value.replaceAll("\\", "/");
  const command = `node "${slashes(scriptPath)}" "${slashes(serverDir)}"`;
  const ours = (hook) => typeof hook?.command === "string" && hook.command.includes(roleScriptName);

  function expected(driver) {
    const hooks = [{ type: "command", command, timeout: 10 }];
    return {
      SessionStart: { hooks },
      UserPromptSubmit: { hooks },
      PreToolUse: { matcher: roleDrivers[driver].subagents, hooks },
    };
  }

  const configFile = (driver) => rolePath.join(roleDrivers[driver].home(env), roleDrivers[driver].file);

  function load(file) {
    let text;
    try {
      text = roleFs.readFileSync(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
    let value;
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error(file + " is not valid JSON. Fix it before changing hooks.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error(file + " is not valid JSON settings. Fix it before changing hooks.");
    return value;
  }

  function ownGroups(config, event) {
    const groups = Array.isArray(config.hooks?.[event]) ? config.hooks[event] : [];
    return groups
      .map((group, index) => ({ group, index }))
      .filter(({ group }) => group?.hooks?.some(ours));
  }

  // A provider instance may point at its own home folder, which this installer does not edit.
  function customHomes() {
    try {
      const settings = load(rolePath.resolve(t3x.dataDir, "../../../settings.json"));
      return new Set(Object.entries(settings.providerInstances ?? {})
        .filter(([, instance]) => instance?.config?.homePath)
        .map(([id]) => id));
    } catch (error) {
      t3x.log(error.message);
      return new Set();
    }
  }

  // Codex skips a new hook until the user approves it in /hooks.
  function approved(file, groups) {
    let config;
    try {
      config = roleFs.readFileSync(rolePath.join(rolePath.dirname(file), "config.toml"), "utf8");
    } catch {
      return false;
    }
    return groups.every(([event, index]) => {
      const key = file + ":" + event.replace(/(?!^)([A-Z])/g, "_$1").toLowerCase() + ":" + index + ":";
      const start = config.indexOf(key);
      if (start < 0) return false;
      const section = config.slice(start, (config.indexOf("\n[", start) + 1 || config.length + 1) - 1);
      return section.includes("trusted_hash") && !/^enabled\s*=\s*false/m.test(section);
    });
  }

  function inspect(driver) {
    const file = configFile(driver);
    let config;
    try {
      config = load(file);
    } catch (error) {
      return { state: "invalid", file, message: error.message };
    }
    const wanted = expected(driver);
    const found = Object.keys(wanted).map((event) => [event, ownGroups(config, event)]);
    if (found.every(([, groups]) => !groups.length)) return { state: "missing", file };
    let current = "";
    try {
      current = roleFs.readFileSync(scriptPath, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const matches = current === script && found.every(
      ([event, groups]) => groups.length === 1 && roleSame(groups[0].group, wanted[event]));
    if (!matches) return { state: "outdated", file };
    return {
      state: "installed", file,
      ...(driver === "codex"
        ? { needsApproval: !approved(file, found.map(([event, groups]) => [event, groups[0].index])) }
        : {}),
    };
  }

  function describe({ instanceId, driver }, custom) {
    if (!Object.hasOwn(roleDrivers, driver)) return { instanceId, driver, state: "unsupported" };
    if (custom.has(instanceId)) return { instanceId, driver, state: "custom" };
    return { instanceId, driver, ...inspect(driver) };
  }

  function write(file, text) {
    roleFs.mkdirSync(rolePath.dirname(file), { recursive: true });
    // Follow a linked settings file instead of replacing the link.
    const target = roleFs.existsSync(file) ? roleFs.realpathSync(file) : file;
    const temp = target + "." + process.pid + ".t3o.tmp";
    const mode = roleFs.existsSync(target) ? roleFs.statSync(target).mode : 0o600;
    try {
      roleFs.writeFileSync(temp, text, { mode });
      roleFs.renameSync(temp, target);
    } finally {
      roleFs.rmSync(temp, { force: true });
    }
  }

  function change(driver, install) {
    const file = configFile(driver);
    const config = load(file);
    const hooks = { ...config.hooks };
    for (const [event, group] of Object.entries(expected(driver))) {
      const others = (Array.isArray(hooks[event]) ? hooks[event] : [])
        .map((item) => item?.hooks?.some(ours)
          ? { ...item, hooks: item.hooks.filter((hook) => !ours(hook)) } : item)
        .filter((item) => !Array.isArray(item?.hooks) || item.hooks.length);
      if (install) others.push(group);
      if (others.length) hooks[event] = others;
      else delete hooks[event];
    }
    const next = { ...config, hooks };
    if (!Object.keys(hooks).length) delete next.hooks;
    if (roleFs.existsSync(file) && !roleFs.existsSync(file + ".t3o.bak"))
      roleFs.copyFileSync(file, file + ".t3o.bak");
    if (install) write(scriptPath, script);
    write(file, JSON.stringify(next, null, 2) + "\n");
  }

  return {
    async status({ providers = [] } = {}) {
      const custom = customHomes();
      return providers.map((provider) => describe(provider, custom));
    },
    async apply({ providers = [], instanceId, action }) {
      const provider = providers.find((item) => item.instanceId === instanceId);
      if (!provider) throw new Error("Choose a provider from the list.");
      const { state } = describe(provider, customHomes());
      if (state === "unsupported" || state === "custom")
        throw new Error("The role hook cannot be managed for this provider.");
      if (!["install", "uninstall"].includes(action)) throw new Error("Unknown hook action.");
      if (action === "install" && !nodeAvailable())
        throw new Error("Node.js was not found on PATH. Install it, restart T3 Code, then try again.");
      change(provider.driver, action === "install");
      return describe(provider, customHomes());
    },
  };
}

export { roleHooks };
