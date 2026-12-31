const { React, h } = host;
let bridgePromise;
const emptyProviders = [];

async function importComposerBridge() {
  for (const bundle of composerBundles) {
    try {
      const module = await import(bundle.composer);
      const commands = await import(bundle.commands);
      return composerBridge(module, commands, bundle);
    } catch {
      // Each host serves its own pair of composer and command chunks.
    }
  }
  throw new Error("T3 Orchestrator supports the T3 Code 0.1.17 and 0.1.18 composer interfaces.");
}

function loadBridge() {
  bridgePromise ??= importComposerBridge();
  return bridgePromise;
}

const presetSyncs = new Map();

function threadPreset(saved, configs) {
  const id = saved.preset ?? "default";
  if (id !== "default" && !Object.hasOwn(configs, id))
    return { id: "default", missing: true, explicit: false };
  return { id, explicit: saved.presetExplicit === true };
}

function readyHook(status) {
  return !status.remote && status.version === 1 && status.compatible === true;
}

async function verifyPolicy(scope, policy, selection) {
  const status = await host.server.call("delegation.status", scope);
  if ((policy && !readyHook(status)) || JSON.stringify(status.policy ?? null) !== JSON.stringify(policy))
    throw new Error("Could not verify preset enforcement. Open Orchestrator Settings.");
  if (selection && (status.selection?.role !== selection.role || status.selection?.preset !== selection.preset))
    throw new Error("Could not verify the selected role and preset. Reopen the thread and retry.");
}

// T3EX 0.1.17 exposes per-key subscriptions but no enumeration. Only discover
// our own legacy thread keys here. All writes still go through host.storage.
async function savedThreadKeys() {
  const prefix = "ext:t3-orchestrator:thread:";
  if (typeof indexedDB === "undefined") return [];
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("t3x", 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const keys = db.transaction("kv").objectStore("kv").getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"));
        keys.onsuccess = () => resolve(keys.result.map((k) => k.slice("ext:t3-orchestrator:".length)));
        keys.onerror = () => reject(keys.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

async function clearPresetThreads(id, keys) {
  for (const key of keys) {
    const saved = host.storage.get(key, {});
    if (saved.preset !== id) continue;
    const threadKey = key.slice("thread:".length);
    const environmentId = threadKey.split(":")[0];
    await host.storage.set(key, { ...saved, preset: "default", presetExplicit: true });
    await reconcileThreadPreset({ threadKey, environmentId });
  }
}

let publishedCatalog;
async function publishMobileCatalog(configs) {
  if (publishedCatalog === configs) return;
  await host.server.call("mobile.catalog", configs);
  publishedCatalog = configs;
}

function reconcileThreadPreset(chat, thread) {
  const key = "thread:" + chat.threadKey;
  const scope = delegationScope(chat);
  const previous = presetSyncs.get(key) ?? Promise.resolve();
  const operation = previous
    .catch(() => {})
    .then(async () => {
      const backend = await host.server.call("delegation.status", scope);
      const configs = upgradePresetCatalog(host.storage.get(presetStorageKey, presets));
      let current = host.storage.get(key, {});
      const shared = backend.mobile && readyHook(backend);
      if (shared) {
        await publishMobileCatalog(configs);
        const remote = backend.selection;
        if (remote?.revision && remote.revision !== current.mobileRevision) {
          current = { ...current, role: remote.role, preset: remote.preset,
            presetExplicit: true, mobileRevision: remote.revision };
          await host.storage.set(key, current);
        }
      }
      const choice = threadPreset(current, configs);
      let id = choice.id;
      const explicitDefault = id === "default" && (choice.explicit || choice.missing);
      if (choice.missing) {
        current = { ...current, preset: "default", presetExplicit: true };
        await host.storage.set(key, current);
      }
      if (id === "default" && !explicitDefault && backend.policy) {
        id = Object.keys(configs).find(
          (candidate) => presetMatchesPolicy(candidate, configs, backend.policy)
        );
        if (!id)
          throw new Error(
            "The saved backend preset is missing from Settings. Restore it or select an explicit preset."
          );
        current = { ...current, preset: id };
        await host.storage.set(key, current);
      }
      const policy = delegationPolicy(id, configs);
      if (backend.remote && policy) throw new Error("Preset enforcement is unavailable for this remote thread.");
      if (policy && !readyHook(backend)) throw new Error("Repair preset enforcement in Orchestrator Settings before sending.");
      const selection = shared && {
        role: selectedRole(current, thread), preset: id, revision: backend.selection?.revision ?? null,
      };
      const selectionChanged = shared &&
        (selection.role !== backend.selection?.role || id !== backend.selection?.preset);
      const policyChanged = JSON.stringify(backend.policy) !== JSON.stringify(policy);
      if (selectionChanged || (backend.version === 1 && policyChanged && (policy || explicitDefault))) {
        await host.server.call("delegation.apply", { ...scope, policy,
          ...(shared ? {selection, expectedRevision: selection.revision} : {}) });
        await verifyPolicy(scope, policy, selection);
      }
      return { ...current, preset: id };
    });
  presetSyncs.set(key, operation);
  const cleanup = () => {
    if (presetSyncs.get(key) === operation) presetSyncs.delete(key);
  };
  void operation.then(cleanup, cleanup);
  return operation;
}

function RouteStatus({ text }) {
  const line = React.useRef(null);
  const previous = React.useRef(null);
  React.useLayoutEffect(() => {
    const changed = previous.current !== null && previous.current !== text;
    previous.current = text;
    if (!changed || !text || !line.current?.animate) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motion = line.current.animate(
      reduced
        ? [{backgroundColor:"color-mix(in srgb, var(--ring) 16%, transparent)"},{backgroundColor:"transparent"}]
        : [
            {backgroundColor:"color-mix(in srgb, var(--ring) 19%, transparent)",clipPath:"inset(0 18% 0 0)"},
            {backgroundColor:"color-mix(in srgb, var(--ring) 9%, transparent)",clipPath:"inset(0)",offset:.42},
            {backgroundColor:"transparent",clipPath:"inset(0)"},
          ],
      {duration:reduced ? 140 : 300,easing:"cubic-bezier(.16,1,.3,1)"}
    );
    return () => motion.cancel();
  }, [text]);
  return h("div", {role:"status", className:"t3o-route-status"},
    h("span", {ref:line, className:"t3o-route-highlight","aria-hidden":true}),
    h("span", {className:"t3o-route-label"}, text));
}

function ThreadControls({
  chat,
  bridge,
  thread = {},
  noticeMount,
  needsHook = false,
  catalog = chat.providers ?? emptyProviders,
}) {
  const key = "thread:" + chat.threadKey;
  const saved = host.storage.use(key, {});
  const all = upgradePresetCatalog(host.storage.use(presetStorageKey, presets));
  const role = selectedRole(saved, thread);
  const preset = threadPreset(saved, all).id;
  const [status, setStatus] = React.useState("");
  const [actionError, setActionError] = React.useState("");
  const [overriddenPreset, setOverriddenPreset] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const pending = React.useRef(null);
  const own = React.useRef(false);
  const blocks = React.useRef(new Map());
  const lastFailure = React.useRef(null);
  const lastSent = React.useRef(null);
  const [tick, wake] = React.useState(0);
  const ref = bridge.threadRef?.(chat);

  async function save(change) {
    try {
      setBusy(true);
      setActionError("");
      const next = { ...host.storage.get(key, {}), ...change };
      if (Object.hasOwn(change, "preset")) next.presetExplicit = true;
      pending.current = host.storage.set(key, next);
      await pending.current;
      if (Object.hasOwn(change, "preset") && change.preset !== "default") setOverriddenPreset(null);
    } catch (error) {
      setActionError(error.message);
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  function sync(target, mode) {
    own.current = true;
    try {
      bridge.sync(ref, target, mode);
    } finally {
      own.current = false;
    }
  }
  function resolve(id, chosenRole, previous, tried = new Set()) {
    const configs = upgradePresetCatalog(host.storage.get(presetStorageKey, presets));
    refreshRejections(blocks.current, catalog);
    const { parent: chosen, interaction } = prepareTurn(
      chosenRole,
      id,
      catalog,
      configs,
      (t) => rowAvailable(t, tried, blocks.current)
    );
    const route = { interactionMode: interaction };
    if (!chosen) return { route, note: "" };
    const index = configs[id].lanes[roles[chosenRole][0]].indexOf(chosen);
    route.modelSelection = selectionFor(chosen, previous);
    return {
      route,
      note: routeNotice(route.modelSelection, index > 0 ? fallbackLabel(chosen, catalog) : ""),
    };
  }

  React.useLayoutEffect(() => {
    if (preset === "default") return;
    const read = () => {
      const draft = bridge.readDraft(ref);
      return draft.modelSelectionExplicit ? draft.modelSelectionByProvider?.[draft.activeProvider] : null;
    };
    let previous = read();
    return bridge.subscribeDraft(() => {
      const next = read(),
        old = previous;
      if (!next) return; // Native release clears the draft but retains the effective selection.
      previous = next;
      const currentRole = selectedRole(host.storage.get(key, {}), thread);
      // A native draft update must not clear a router's delegation policy.
      if (currentRole !== "orchestrator" && !own.current &&
          (!old || modelKey(old) !== modelKey(next)) && !pending.current) {
        setOverriddenPreset(preset);
        void save({ preset: "default" });
      }
    });
  }, [preset, chat.threadKey, thread, bridge]);

  React.useLayoutEffect(() => {
    const failureId = JSON.stringify([
      thread.lastErrorCode,
      thread.lastError,
      thread.usageLimitResetAt,
      thread.latestRun?.runId ?? thread.latestRunId,
    ]);
    if (thread.lastErrorClass || thread.lastErrorCode) {
      if (lastFailure.current !== failureId) {
        lastFailure.current = failureId;
        const failure = {
          code: thread.lastErrorCode,
          class: thread.lastErrorClass,
          resetAt: thread.usageLimitResetAt,
        };
        const rejected = thread.recordedSelection ?? lastSent.current ?? thread.modelSelection;
        if (rejected) rememberRejection(blocks.current, rejected, failure, catalog);
      }
    } else lastFailure.current = null;
    if (pending.current || busy) return;
    try {
      const { route, note } = resolve(preset, role, thread.modelSelection);
      sync(route.modelSelection, route.interactionMode);
      setStatus(note);
    } catch (error) {
      setStatus(error.message);
    }
    if (preset === "default") return;
    const resets = [...blocks.current.values()].map(block => block.until);
    for (const p of catalog)
      for (const obj of [p, ...(p.models ?? [])])
        for (const window of obj.usageLimits?.windows ?? [])
          if (window.usedPercent >= 100) resets.push(resetTime(window.resetsAt));
    const now = Date.now(),
      next = Math.min(...resets.filter((at) => at > now));
    if (Number.isFinite(next)) {
      const timer = setTimeout(() => wake((n) => n + 1), Math.min(next - now + 30, 2147483647));
      return () => clearTimeout(timer);
    }
  }, [
    preset,
    role,
    all,
    catalog,
    tick,
    thread.lastErrorCode,
    thread.lastErrorClass,
    thread.lastError,
    thread.usageLimitResetAt,
    thread.latestRun?.runId ?? thread.latestRunId,
    busy,
  ]);

  React.useLayoutEffect(
    () =>
      bridge.subscribeTurn(chat.threadKey, async (selection, failure, tried, rejected) => {
        try {
          setActionError("");
          await pending.current;
          const current = await reconcileThreadPreset(chat, thread);
          const id = current.preset;
          if (failure && id === "default") throw failure;
          if (failure && rejected) {
            rememberRejection(blocks.current, rejected, failure, catalog);
            wake((n) => n + 1);
          }
          const { route, note } = resolve(id, selectedRole(current, thread), selection, tried);
          const active = chat.providerInstanceId ?? selection?.instanceId;
          if (
            route.modelSelection &&
            active &&
            active !== route.modelSelection.instanceId &&
            !(await host.confirm(
              "Switch to " +
                route.modelSelection.instanceId +
                " for this message? This can replace the current provider session."
            ))
          )
            throw new Error("Provider switch cancelled.");
          if (host.chat.last()?.threadKey !== chat.threadKey) throw new Error("Thread changed before sending.");
          lastSent.current = route.modelSelection ?? selection;
          setStatus(note);
          return route;
        } catch (error) {
          setActionError(error.message);
          throw error;
        }
      }),
    [bridge, chat.threadKey, thread, catalog]
  );
  const roleChoices = [
    "orchestrator",
    "planner",
    "builder",
    "quick",
    ...participantRoles.filter((id) => !Object.hasOwn(modes, id)),
  ].map((id, index) => ({ id, label: roleLabel(id), checked: id === role,
    group: index === 4 ? "Specialist roles" : undefined }));
  const presetChoices = [
    { id: "default", label: "Default", detail: "Use the model selected in T3", checked: preset === "default" },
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
  const previousPreset = preset === "default" ? all[overriddenPreset] : null;
  return h(
    "div",
    { className: "t3-orchestrator-controls" },
    trigger("role", "Orchestrator role", roleLabel(role), roleChoices),
    trigger("preset", "Orchestrator preset", all[preset]?.label ?? "Default", presetChoices),
    (status || needsHook || actionError || previousPreset) &&
      noticeMount &&
      bridge.createPortal(
        h(
          "div",
          { className: "t3o-notice" },
          actionError && h("div", {role:"alert"}, actionError),
          h(RouteStatus, {text:actionError ? "" : status}),
          previousPreset && h("div", {className:"t3o-override"},
            h("span", {role:"status"}, "Manual model selected. Preset switched to Default."),
            h("button", {type:"button", disabled:busy, onClick: () => save({preset:overriddenPreset})},
              "Use " + previousPreset.label)),
          needsHook &&
            h(
              "span",
              { className: "t3o-hook-warning" },
              "Preset enforcement needs the T3EX hook. ",
              h("button", { type: "button", onClick: () => host.openSettings() }, "Open Orchestrator Settings")
            )
        ),
        noticeMount
      )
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

const effortDisplayKey = "display-effort";

function routeNotice(selection, fallback) {
  const options = selection.options;
  const variant = options.find((o) => o.id === "variant")?.value;
  const effort = recordedEffort(selection);
  return [
    fallback,
    selection.model,
    effort && "Effort: " + effort,
    typeof variant === "string" &&
      !effortOrder.includes(variant) &&
      !["", "auto", "default", "t3:default"].includes(variant) &&
      "Variant: " + choiceLabel(variant),
    fallback && "Primary unavailable",
  ]
    .filter(Boolean)
    .join(" · ");
}

function recordedEffort(selection) {
  const options = selection?.options ?? [];
  const value =
    options.find((o) => o.id === "reasoningEffort" || o.id === "effort" || o.id === "thinking")?.value ??
    options.find((o) => o.id === "variant" && effortOrder.includes(o.value))?.value;
  return typeof value === "string" && !["auto", "default", "t3:default"].includes(value) ? choiceLabel(value) : null;
}

function subagentEffort(subagent, row) {
  const launch = subagent.modelSelection;
  const child = subagent.childThread?.modelSelection ?? row?.childShell?.modelSelection;
  const model = subagent.model ?? launch?.model ?? child?.model;
  const instance = subagent.providerInstanceId ?? launch?.instanceId ?? child?.instanceId;
  // Prefer the launch record. A matching child can fill in missing launch options.
  for (const selection of [launch, row?.rawSubagent?.modelSelection, child]) {
    if (!selection || selection.model !== model || selection.instanceId !== instance) continue;
    const effort = recordedEffort(selection);
    if (effort) return effort;
  }
  return null;
}

// Model settings of subagent child threads, keyed by thread id. Shared by every composer
// instance so that they all draw the same labels.
const childSelections = new Map();

// The T3 renderer does not expose tooltip slots. Read the native component's props so identical
// thread titles cannot mix up recorded selections. Match props, never minified component names.
function detailProps(element) {
  const key = Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
  let detail;
  for (let fiber = element[key]; fiber; fiber = fiber.return) {
    const props = fiber.memoizedProps;
    if (!props) continue;
    if (props.row?.subagent || props.row?.rawSubagent) {
      if (!detail) return { kind: "row", props, row: props.row };
      detail.row = props.row;
      break;
    }
    if (typeof props.modelLabel === "string" && "thread" in props) return detail ?? { kind: "session", props };
    if ("providerInstanceId" in props && "modelSelection" in props && "model" in props)
      detail ??= { kind: "detail", props };
  }
  return detail;
}

function updateEffortDetails(display) {
  const current = new Set();
  for (const element of document.querySelectorAll(
    'div.min-w-0.truncate[class~="text-foreground/75"], span.min-w-0.truncate, [data-subagent-panel-row] span.shrink-0'
  )) {
    const data = detailProps(element);
    const rowId = element.closest?.("[data-subagent-panel-row]")?.getAttribute("data-subagent-panel-row");
    if (!data && !rowId) continue;
    const { kind, props } = data ?? { kind: "row" };
    const isSession = kind === "session";
    const isRow = kind === "row";
    if (isSession) {
      if (element.tagName !== "DIV" || !props.modelLabel) continue;
      const modelLabel =
        props.showInstanceBadge && props.providerEntry
          ? props.modelLabel + " · " + props.providerEntry.displayName
          : props.modelLabel;
      if (element.firstChild?.nodeValue !== modelLabel) continue;
    } else if (isRow) {
      // The native model cell is the first item in the clipped metadata row.
      if (
        !element.matches("span.shrink-0") ||
        element.classList.length !== 1 ||
        element.parentElement.firstElementChild !== element ||
        !element.parentElement.matches(".overflow-hidden.text-2xs.text-muted-foreground") ||
        !element.firstChild?.nodeValue?.trim()
      )
        continue;
    } else if (
      element.tagName !== "SPAN" ||
      !element.parentElement.matches('.inline-flex.min-w-0.items-center[class~="text-foreground/75"]')
    ) {
      continue;
    }

    const child = isRow ? data?.row.subagent ?? data?.row.rawSubagent : props;
    const selection = isSession ? props.thread?.modelSelection : null;
    const nativeEffort =
      isSession || isRow
        ? null
        : [...element.parentElement.children].find(
            (node) => node !== element && node.matches(".inline-flex.shrink-0") && node.textContent.trim()
          );
    if (nativeEffort) {
      if (display.subagent === false) {
        current.add(nativeEffort);
        nativeEffort.classList.add("t3o-hide-native-effort");
      }
      continue;
    }
    if (display[isSession ? "session" : "subagent"] === false) continue;
    if (isSession && props.modelInstanceId !== selection?.instanceId) continue;
    const effort = isSession
      ? recordedEffort(selection)
      : (child && subagentEffort(child, data.row)) ?? recordedEffort(childSelections.get(rowId));
    if (!effort) continue;
    const badge = element.querySelector(".t3o-recorded-effort") ?? document.createElement("span");
    badge.className = "t3o-recorded-effort";
    if (badge.textContent !== " · " + effort) badge.textContent = " · " + effort;
    if (!badge.parentNode) element.append(badge);
    current.add(badge);
  }
  for (const element of document.querySelectorAll(".t3o-recorded-effort, .t3o-hide-native-effort")) {
    if (current.has(element)) continue;
    if (element.matches(".t3o-recorded-effort")) element.remove();
    else element.classList.remove("t3o-hide-native-effort");
  }
}

// Reads one child thread through the extension API, which does not depend on T3 component internals.
function ChildSelection({ environmentId, threadId, onChange }) {
  const atom = React.useMemo(
    () => host.t3.atoms.threads.threadShellAtom({ environmentId, threadId }),
    [environmentId, threadId]
  );
  const selection = host.t3.useAtom(atom)?.modelSelection;
  React.useEffect(() => {
    childSelections.set(threadId, selection);
    onChange();
  }, [threadId, selection]);
  return null;
}

function ComposerControls(chat) {
  const effortDisplay = host.storage.use(effortDisplayKey, {});
  const sessionEffort = effortDisplay.session;
  const subagentEffort = effortDisplay.subagent;
  React.useEffect(() => {
    const update = () => updateEffortDetails({ session: sessionEffort, subagent: subagentEffort });
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      for (const node of document.querySelectorAll(".t3o-recorded-effort")) node.remove();
      for (const node of document.querySelectorAll(".t3o-hide-native-effort"))
        node.classList.remove("t3o-hide-native-effort");
    };
  }, [sessionEffort, subagentEffort]);
  const [rowIds, setRowIds] = React.useState([]);
  const redraw = () => updateEffortDetails({ session: sessionEffort, subagent: subagentEffort });
  const [bridge, setBridge] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [mount, setMount] = React.useState(null);
  const [noticeMount, setNoticeMount] = React.useState(null);
  const [needsHook, setNeedsHook] = React.useState(false);
  const [titleMount, setTitleMount] = React.useState(null);
  const active = !chat.embedded && Boolean(chat.threadKey && chat.environmentId);
  React.useEffect(() => {
    let alive = true;
    setNeedsHook(false);
    if (!active) return;
    Promise.resolve()
      .then(() => host.server.call("delegation.status", delegationScope(chat)))
      .then(
        (status) => {
          if (alive) setNeedsHook(!status.remote && !readyHook(status));
        },
        () => {
          if (alive) setNeedsHook(true);
        }
      );
    return () => {
      alive = false;
    };
  }, [active, chat.threadKey]);

  const ref = React.useMemo(
    () => (active && bridge ? bridge.threadRef(chat) : null),
    [active, bridge, chat.threadKey, chat.environmentId]
  );
  const threadAtom = React.useMemo(() => (ref ? host.t3.atoms.threads.threadShellAtom(ref) : null), [ref]);
  const shell = host.t3.useAtom(threadAtom);
  const catalog =
    host.t3.useAtom(host.t3.atoms.environments.providersByEnvironmentAtom)?.get(chat.environmentId) ?? chat.providers;
  const subscribe = React.useCallback((callback) => bridge?.subscribeDraft(callback) ?? (() => {}), [bridge]);
  const snapshot = React.useCallback(() => (ref ? bridge.readDraft(ref) : emptyDraft), [bridge, ref]);
  const draft = React.useSyncExternalStore(subscribe, snapshot);
  const thread = {
    ...shell,
    lastError: shell?.runtime?.lastError ?? shell?.lastError,
    lastErrorClass: shell?.runtime?.lastErrorClass ?? shell?.lastErrorClass,
    lastErrorCode: shell?.runtime?.lastErrorCode ?? shell?.lastErrorCode,
    usageLimitResetAt: shell?.runtime?.usageLimitResetAt ?? shell?.usageLimitResetAt,
    recordedSelection: shell?.modelSelection,
    modelSelection: draft.modelSelectionByProvider?.[draft.activeProvider] ?? shell?.modelSelection,
    interactionMode: draft.interactionMode ?? shell?.interactionMode,
  };
  const saved = host.storage.use(`thread:${chat.threadKey ?? ""}`, {});
  const configs = upgradePresetCatalog(host.storage.use(presetStorageKey, presets));
  React.useEffect(() => {
    if (!active) return;
    let disposed = false;
    let timer;
    function reconcile(attempt) {
      void reconcileThreadPreset(chat, thread).catch(() => {
        if (!disposed && attempt < 3) timer = setTimeout(() => reconcile(attempt + 1), 500 * (attempt + 1));
      });
    }
    reconcile(0);
    const refresh = () => {
      if (!disposed && !document.hidden && !presetSyncs.has("thread:" + chat.threadKey)) reconcile(0);
    };
    const interval = setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [active, chat.threadKey, saved.role, saved.preset, saved.presetExplicit, configs, shell?.interactionMode, shell?.title]);
  const role = selectedRole(saved, thread);

  React.useEffect(() => {
    if (!active) return;
    let alive = true;
    loadBridge().then(
      (result) => {
        if (alive) setBridge(result);
      },
      (error) => {
        if (alive) setError(error.message);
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
    const notice = document.createElement("div");
    notice.className = "t3o-notice-mount";
    const threadBadge = document.createElement("span");
    function attach() {
      const composer = host.dom.composer();
      if (composer && composer.firstElementChild !== notice) composer.prepend(notice);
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
      const ids = [...document.querySelectorAll("[data-subagent-panel-row]")]
        .map((row) => row.getAttribute("data-subagent-panel-row"))
        .filter(Boolean);
      setRowIds((previous) => (previous.join("\n") === ids.join("\n") ? previous : ids));
    }
    attach();
    setNoticeMount(notice);
    setMount(container);
    setTitleMount(threadBadge);
    const observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      notice.remove();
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
        noticeMount,
        catalog,
        needsHook,
      }),
      mount
    ),
    titleMount &&
      bridge.createPortal(
        h("span", { className: "t3-orchestrator-role-badge", title: "Current role" }, roleLabel(role)),
        titleMount
      ),
    ...(subagentEffort === false ? [] : rowIds).map((threadId) =>
      h(ChildSelection, {
        key: "effort:" + threadId,
        environmentId: chat.environmentId,
        threadId,
        onChange: redraw,
      })
    )
  );
}

host.register("chat.overlay", ComposerControls);
host.settings(PresetSettings);
