const { React, h } = host;
let bridgePromise;

function loadBridge() {
  bridgePromise ??= import(composerModule).then(composerBridge);
  return bridgePromise;
}

function ThreadControls({ chat, bridge, thread, remote }) {
  const key = `thread:${chat.threadKey}`;
  const saved = host.storage.use(key, {});
  const all = host.storage.use(presetStorageKey, presets);
  const role = selectedRole(saved, thread);
  const preset = Object.hasOwn(all, saved.preset) ? saved.preset : "default";
  const [status, setStatus] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const pending = React.useRef(null);

  async function save(change) {
    try {
      setBusy(true);
      pending.current = host.storage.set(key, { ...host.storage.get(key, {}), ...change });
      await pending.current;
      if (bridge.subscribeTurn && !remote) setStatus("");
    } catch (error) {
      setStatus(error.message);
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  React.useLayoutEffect(() => {
    if (remote) {
      setStatus("Private routing is local only. Remote sends use T3 defaults.");
      return;
    }
    if (!bridge.subscribeTurn) {
      setStatus("Private routing unavailable. Open the T3EX Orchestrator companion.");
      return;
    }
    const ref = bridge.threadRef(chat);
    return bridge.subscribeTurn(chat.threadKey, async (messageId, selection) => {
      try {
        await pending.current;
        const live = host.chat.last();
        if (live?.threadKey !== chat.threadKey) throw new Error("Thread changed before sending.");
        const current = host.storage.get(key, {});
        const available = host.storage.get(presetStorageKey, presets);
        const id = Object.hasOwn(available, current.preset) ? current.preset : "default";
        const turn = prepareTurn(selectedRole(current, thread), id, live.providers ?? [], available);
        const route = { interactionMode: turn.interaction };
        if (turn.parent) {
          const { instanceId, model, options } = turn.parent;
          const active = selection?.instanceId ?? live.providerInstanceId;
          if (
            active &&
            active !== instanceId &&
            !(await host.confirm(
              "Switch provider to " + instanceId + " for this message? T3 may replace the current session."
            ))
          ) {
            throw new Error("Provider switch cancelled.");
          }
          const merged = new Map(
            selection?.instanceId === instanceId && selection.model === model
              ? selection.options?.map((o) => [o.id, o.value])
              : []
          );
          for (const [id, value] of Object.entries(options)) merged.set(id, value);
          route.modelSelection = { instanceId, model, options: [...merged].map(([id, value]) => ({ id, value })) };
        }
        await host.server.call("route", { threadId: ref.threadId, messageId, policy: turn.policy });
        setStatus("");
        return route;
      } catch (error) {
        setStatus(error.message);
        throw error;
      }
    });
  }, [bridge, chat.threadKey, thread, remote]);
  const roleChoices = [
    "orchestrator",
    "planner",
    "builder",
    "quick",
    ...participantRoles.filter((id) => !Object.hasOwn(modes, id)),
  ].map((id) => ({ id, label: roleLabel(id), checked: id === role }));
  const presetChoices = [
    { id: "default", label: "Default", checked: preset === "default" },
    ...Object.entries(all).map(([id, item]) => ({ id, label: item.label, checked: id === preset })),
  ];
  const trigger = (field, label, current, items) =>
    h(Dropdown, {
      label,
      current,
      kind: field,
      icon: items.find((item) => item.checked)?.id ?? "layers",
      disabled: busy || !items.length,
      items: items.map((item) => ({ ...item, icon: item.id })),
      select: (id) => save({ [field]: id }),
    });
  return h(
    "div",
    { className: "t3-orchestrator-controls" },
    trigger("role", "Orchestrator role", roleLabel(role), roleChoices),
    trigger("preset", "Orchestrator preset", all[preset]?.label ?? "Default", presetChoices),
    status && h("span", { role: "status", title: status }, status)
  );
}

function composerAttachGroup(composer) {
  const footer = composer?.querySelector("[data-chat-composer-footer]");
  if (!footer) return null;
  return (
    [...footer.children].find(
      (child) => child.classList.contains("me-2") && child.querySelector("button[aria-label]")
    ) ?? null
  );
}

function showChildRoleBadges() {
  const rows = document.querySelectorAll('[data-subagent-panel-row], [class~="group/subagent"]');
  for (const row of rows) {
    if (row.closest("[data-side-chat-pane]")) continue;
    const title = [...row.querySelectorAll("span")].find(
      (span) => !span.children.length && roleFromTitle(span.textContent.trim())
    );
    const role = title && roleFromTitle(title.textContent.trim());
    const existing = row.querySelector("[data-orchestrator-child-role]");
    const labeledTitle = row.querySelector("[data-orchestrator-task-title]");
    const taskTitle = title?.textContent.trim().replace(/^\[[^\]]+\]\s*/, "");
    if (labeledTitle && labeledTitle !== title) delete labeledTitle.dataset.orchestratorTaskTitle;
    if (taskTitle && title.dataset.orchestratorTaskTitle !== taskTitle)
      title.dataset.orchestratorTaskTitle = taskTitle;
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
  const ref = React.useMemo(
    () => (active && bridge ? bridge.threadRef(chat) : null),
    [active, bridge, chat.threadKey, chat.environmentId]
  );
  const threadAtom = React.useMemo(() => (ref ? host.t3.atoms.threads.threadShellAtom(ref) : null), [ref]);
  const shell = host.t3.useAtom(threadAtom);
  const target = host.t3.useAtom(host.t3.atoms.environments.presentationsAtom)?.get(chat.environmentId)
    ?.entry?.target;
  const subscribe = React.useCallback((callback) => bridge?.subscribeDraft(callback) ?? (() => {}), [bridge]);
  const snapshot = React.useCallback(() => (ref ? bridge.readDraft(ref) : emptyDraft), [bridge, ref]);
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
      (result) => {
        if (alive) setBridge(result);
      },
      () => {
        if (alive) setError("T3 Orchestrator requires the T3 Code 0.1.17 composer interface.");
      }
    );
    return () => {
      alive = false;
    };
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
      const chevron = [...document.querySelectorAll("[data-thread-title-chevron]")].find(
        (node) => !node.closest("[data-side-chat-pane]")
      );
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
      document
        .querySelectorAll("[data-orchestrator-task-title]")
        .forEach((title) => delete title.dataset.orchestratorTaskTitle);
      setMount(null);
      setTitleMount(null);
    };
  }, [active, bridge, chat.threadKey]);

  if (!active) return null;
  if (error) return h("div", { className: "t3-orchestrator-unavailable", role: "status" }, error);
  if (!mount || !bridge) return null;
  return h(
    React.Fragment,
    null,
    bridge.createPortal(
      h(ThreadControls, {
        key: chat.threadKey,
        chat,
        bridge,
        thread,
        remote: target && target._tag !== "PrimaryConnectionTarget",
      }),
      mount
    ),
    titleMount &&
      bridge.createPortal(
        h("span", { className: "t3-orchestrator-role-badge", title: "Current role" }, roleLabel(role)),
        titleMount
      )
  );
}

host.register("chat.overlay", ComposerControls);
host.settings(PresetSettings);
