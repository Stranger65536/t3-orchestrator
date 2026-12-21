const { React, h } = host;
let bridgePromise;

function loadBridge() {
  bridgePromise ??= import(composerModule).then(composerBridge);
  return bridgePromise;
}

function ThreadControls({ chat, bridge, thread }) {
  const key = `thread:${chat.threadKey}`;
  const saved = host.storage.use(key, {});
  const all = host.storage.use(presetStorageKey, presets);
  const role = selectedRole(saved, thread);
  const preset = Object.hasOwn(all, saved.preset) ? saved.preset : "";
  const [status, setStatus] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [menu, setMenu] = React.useState(null);
  const preparing = React.useRef(false);

  async function save(change) {
    try {
      await host.storage.set(key, { ...host.storage.get(key, {}), ...change });
      setStatus("");
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function openMenu(event, field, items) {
    const trigger = event.currentTarget;
    const { left, bottom } = trigger.getBoundingClientRect();
    if (trigger.dataset) trigger.dataset.pointerMotion = String(event.detail > 0);
    setMenu(field);
    try {
      const id = await host.contextMenu(items, { x: left, y: bottom + 4 });
      if (id && items.some((item) => item.id === id)) await save({ [field]: id });
    } catch (error) {
      setStatus(error.message);
    } finally {
      setMenu(null);
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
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
          || selectedRole(host.storage.get(key, {}), thread) !== role) {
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
  const roleChoices = ["orchestrator", "planner", "builder", "quick", ...participantRoles.filter((id) => !Object.hasOwn(modes, id))]
    .map((id) => ({ id, label: roleLabel(id), checked: id === role }));
  const presetChoices = Object.entries(all).map(([id, item]) => ({ id, label: item.label, checked: id === preset }));
  const trigger = (field, label, current, items) => {
    const descriptionId = `t3-orchestrator-${chat.threadKey}-${field}`;
    return h("button", {
      type: "button", className: "t3-orchestrator-trigger", title: label, "aria-label": label,
      "aria-describedby": descriptionId, "aria-haspopup": "menu", "aria-expanded": menu === field,
      disabled: busy || items.length === 0,
      onClick: (event) => openMenu(event, field, items),
    }, h("span", { id: descriptionId }, current), h("span", { className: "t3-orchestrator-chevron", "aria-hidden": true }));
  };
  return h("div", { className: "t3-orchestrator-controls" },
    trigger("role", "Orchestrator role", roleLabel(role), roleChoices),
    trigger("preset", "Orchestrator preset", all[preset]?.label ?? "Choose preset", presetChoices),
    h("button", { type: "button", disabled: !preset || unavailable, onClick: prepare }, "Prepare turn"),
    status && h("span", { role: "status", title: status }, status),
  );
}

function composerAttachGroup(composer) {
  const footer = composer?.querySelector("[data-chat-composer-footer]");
  if (!footer) return null;
  return [...footer.children].find((child) => child.classList.contains("me-2")
    && child.querySelector("button[aria-label]")) ?? null;
}

function showChildRoleBadges() {
  const rows = document.querySelectorAll('[data-subagent-panel-row], [class~="group/subagent"]');
  for (const row of rows) {
    if (row.closest("[data-side-chat-pane]")) continue;
    const title = [...row.querySelectorAll("span")].find((span) => !span.children.length && roleFromTitle(span.textContent.trim()));
    const role = title && roleFromTitle(title.textContent.trim());
    const existing = row.querySelector("[data-orchestrator-child-role]");
    const labeledTitle = row.querySelector("[data-orchestrator-task-title]");
    const taskTitle = title?.textContent.trim().replace(/^\[[^\]]+\]\s*/, "");
    if (labeledTitle && labeledTitle !== title) delete labeledTitle.dataset.orchestratorTaskTitle;
    if (taskTitle && title.dataset.orchestratorTaskTitle !== taskTitle) title.dataset.orchestratorTaskTitle = taskTitle;
    if (!role) {
      existing?.remove();
    } else if (existing?.dataset.orchestratorChildRole !== role) {
      existing?.remove();
      const badge = document.createElement("span");
      badge.className = "t3-orchestrator-role-badge";
      badge.dataset.orchestratorChildRole = role;
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = roleLabel(role);
      title.before(badge);
    }
  }
}

function ComposerControls(chat) {
  const [bridge, setBridge] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [mount, setMount] = React.useState(null);
  const [titleMount, setTitleMount] = React.useState(null);
  const active = !chat.embedded && Boolean(chat.threadKey && chat.environmentId);
  const ref = React.useMemo(() => active && bridge ? bridge.threadRef(chat) : null,
    [active, bridge, chat.threadKey, chat.environmentId]);
  const threadAtom = React.useMemo(() => ref ? host.t3.atoms.threads.threadShellAtom(ref) : null, [ref]);
  const shell = host.t3.useAtom(threadAtom);
  const subscribe = React.useCallback((callback) => bridge?.subscribeDraft(callback) ?? (() => {}), [bridge]);
  const snapshot = React.useCallback(() => ref ? bridge.readDraft(ref) : emptyDraft, [bridge, ref]);
  const draft = React.useSyncExternalStore(subscribe, snapshot);
  const thread = {
    ...shell,
    modelSelection: draft.modelSelectionByProvider?.[draft.activeProvider] ?? shell?.modelSelection,
    interactionMode: draft.interactionMode ?? shell?.interactionMode,
  };
  const saved = host.storage.use(`thread:${chat.threadKey ?? ""}`, {});
  const role = selectedRole(saved, thread);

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
    const threadBadge = document.createElement("span");
    function attach() {
      const composer = host.dom.composer();
      const attachGroup = composerAttachGroup(composer);
      const footer = composer?.querySelector("[data-chat-composer-footer]");
      if (attachGroup && attachGroup.nextElementSibling !== container) attachGroup.after(container);
      if (!attachGroup && footer && container.parentNode !== footer) footer.prepend(container);
      const chevron = [...document.querySelectorAll("[data-thread-title-chevron]")]
        .find((node) => !node.closest("[data-side-chat-pane]"));
      const heading = chevron?.closest('button, [role="button"]') ?? chevron?.parentElement;
      if (heading && heading.nextElementSibling !== threadBadge) heading.after(threadBadge);
      showChildRoleBadges();
    }
    attach();
    setMount(container);
    setTitleMount(threadBadge);
    const observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      container.remove();
      threadBadge.remove();
      document.querySelectorAll("[data-orchestrator-child-role]").forEach((badge) => badge.remove());
      document.querySelectorAll("[data-orchestrator-task-title]").forEach((title) => delete title.dataset.orchestratorTaskTitle);
      setMount(null);
      setTitleMount(null);
    };
  }, [active, bridge, chat.threadKey]);

  if (!active) return null;
  if (error) return h("div", { className: "t3-orchestrator-unavailable", role: "status" }, error);
  if (!mount || !bridge) return null;
  return h(React.Fragment, null,
    bridge.createPortal(h(ThreadControls, { key: chat.threadKey, chat, bridge, thread }), mount),
    titleMount && bridge.createPortal(h("span", { className: "t3-orchestrator-role-badge", title: "Current role" },
      roleLabel(role)), titleMount),
  );
}

host.register("chat.overlay", ComposerControls);
host.settings(PresetSettings);
