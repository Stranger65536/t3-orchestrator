const { React, h } = host;
let bridgePromise;

function loadBridge() {
  bridgePromise ??= import(composerModule).then(composerBridge);
  return bridgePromise;
}

function ThreadControls({ chat, bridge }) {
  const key = `thread:${chat.threadKey}`;
  const saved = host.storage.use(key, {});
  const all = host.storage.use(presetStorageKey, presets);
  const role = selectedRole(saved);
  const preset = Object.hasOwn(all, saved.preset) ? saved.preset : "";
  const [status, setStatus] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const preparing = React.useRef(false);

  async function save(change) {
    try {
      await host.storage.set(key, { ...host.storage.get(key, {}), ...change });
      setStatus("");
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function prepare() {
    if (preparing.current) return;
    preparing.current = true;
    setBusy(true);
    setStatus("");
    try {
      const ref = bridge.threadRef(chat);
      const read = () => {
        const live = host.chat.last();
        if (live?.threadKey !== chat.threadKey || live.working || live.awaiting) {
          throw new Error("Wait for the thread to be idle before preparing this turn.");
        }
        const draft = bridge.readDraft(ref);
        return {
          activeProvider: draft.activeProvider ?? live.providerInstanceId,
          turn: prepareTurn(role, preset, live.providers ?? [], draft.prompt ?? "", host.storage.get(presetStorageKey, presets)),
        };
      };
      const initial = read();
      const changesProvider = initial.activeProvider && initial.activeProvider !== initial.turn.parent.instanceId;
      if (changesProvider && !await host.confirm(
        `Switch providers for the next turn?\nT3 can replace the live provider session. The prepared draft will use ${targetLabel(initial.turn.parent)}.`,
      )) return;
      const latest = read();
      if (JSON.stringify(latest.turn.parent) !== JSON.stringify(initial.turn.parent)
          || latest.activeProvider !== initial.activeProvider
          || host.storage.get(presetStorageKey, presets)[preset] !== all[preset]) {
        throw new Error("The model selection changed. Prepare the turn again.");
      }
      if (host.storage.get(key, {}).preset !== preset
          || selectedRole(host.storage.get(key, {})) !== role) {
        throw new Error("The preset or role changed. Prepare the turn again.");
      }
      bridge.stage(ref, latest.turn);
      setStatus(`Prepared · ${targetLabel(latest.turn.parent)}`);
    } catch (error) {
      setStatus(error.message);
    } finally {
      preparing.current = false;
      setBusy(false);
    }
  }

  const unavailable = !bridge || busy || chat.working || Boolean(chat.awaiting);
  return h("div", { className: "t3-orchestrator-controls" },
    h("select", {
      "aria-label": "Orchestrator role", value: role, disabled: busy,
      onChange: (event) => save({ role: event.target.value }),
    }, ["orchestrator", "planner", "builder", "quick", ...participantRoles.filter((id) => !Object.hasOwn(modes, id))]
      .map((id) => h("option", { key: id, value: id }, roleLabel(id)))),
    h("select", {
      "aria-label": "Orchestrator preset", value: preset, disabled: busy,
      onChange: (event) => save({ preset: event.target.value }),
    }, h("option", { value: "" }, "Choose preset"),
    Object.entries(all).map(([id, item]) => h("option", { key: id, value: id }, item.label))),
    h("button", { type: "button", disabled: !preset || unavailable, onClick: prepare }, "Prepare turn"),
    status && h("span", { role: "status" }, status),
  );
}

function ComposerControls(chat) {
  const [bridge, setBridge] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [mount, setMount] = React.useState(null);
  const active = !chat.embedded && Boolean(chat.threadKey && chat.environmentId);

  React.useEffect(() => {
    if (!active) return;
    let alive = true;
    loadBridge().then(
      (result) => { if (alive) setBridge(result); },
      () => { if (alive) setError("T3 Orchestrator requires the T3 Code 0.1.17 composer interface."); },
    );
    return () => { alive = false; };
  }, [active]);

  React.useEffect(() => {
    if (!active || !bridge) return;
    const container = document.createElement("div");
    container.className = "t3-orchestrator-mount";
    function attach() {
      const composer = host.dom.composer();
      const candidate = composer?.querySelector("[data-chat-provider-model-picker]");
      const picker = host.dom.modelPicker(candidate);
      if (picker?.parentNode && picker.nextElementSibling !== container) picker.after(container);
      if (!picker && composer && container.parentNode !== composer) composer.append(container);
    }
    attach();
    setMount(container);
    const observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      container.remove();
      setMount(null);
    };
  }, [active, bridge, chat.threadKey]);

  if (!active) return null;
  if (error) return h("div", { className: "t3-orchestrator-unavailable", role: "status" }, error);
  if (!mount || !bridge) return null;
  return bridge.createPortal(h(ThreadControls, { key: chat.threadKey, chat, bridge }), mount);
}

host.register("chat.overlay", ComposerControls);
host.settings(PresetSettings);
