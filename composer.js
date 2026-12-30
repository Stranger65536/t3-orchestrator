// T3X exposes the composer anchor. Draft and send APIs are private to each T3 bundle.
const composerBundles = [
  {
    composer: "/assets/ownerWindow-yERPV0Qm.js",
    commands: "/assets/PierreEntryIcon-DWjsIoyw.js",
    exports: ["Zo", "wM", "cU", "Bx", "mG", "nK", "eG", "uG"],
  },
  {
    composer: "/assets/ownerWindow-C16ireSR.js",
    commands: "/assets/PierreEntryIcon-CBgEP0BP.js",
    exports: ["as", "mO", "hR", "Lb", "sB", "JB", "Yz", "rB"],
  },
];

function composerBridge(module, commands, bundle) {
  const [storeKey, scope, portal, command, fn, tryPromise, catchCause, failCause] = bundle.exports;
  const store = module[storeKey];
  const scopeKey = module[scope];
  const createPortal = module[portal]?.()?.createPortal;
  const state = store?.getState?.();
  const required = ["getDraftIdByRef", "setModelSelection", "setInteractionMode"];
  if (
    typeof scopeKey !== "function" ||
    typeof createPortal !== "function" ||
    !state?.draftsByThreadKey ||
    required.some((key) => typeof state[key] !== "function")
  ) {
    throw new Error("This T3 build does not expose the supported composer interface.");
  }

  function threadRef(chat) {
    const environmentId = chat.environmentId;
    const prefix = `${environmentId}:`;
    if (!environmentId || !chat.threadKey?.startsWith(prefix)) throw new Error("Open a T3 thread first.");
    const threadId = chat.threadKey.slice(prefix.length);
    const ref = { environmentId, threadId };
    if (!threadId || scopeKey(ref) !== chat.threadKey) throw new Error("The active thread could not be identified.");
    return ref;
  }

  function readDraft(ref) {
    const state = store.getState();
    return (
      state.draftsByThreadKey[scopeKey(ref)] ?? state.draftsByThreadKey[state.getDraftIdByRef(ref)] ?? emptyDraft
    );
  }

  function sync(ref, selection, mode) {
    const draft = readDraft(ref);
    const current = draft.modelSelectionByProvider?.[draft.activeProvider];
    if (
      selection &&
      (!draft.modelSelectionExplicit ||
        modelKey(current) !== modelKey(selection) ||
        (current?.options?.length ?? 0) !== selection.options.length ||
        selection.options.some((o) => !current?.options?.some((c) => c.id === o.id && c.value === o.value)))
    )
      store.getState().setModelSelection(ref, selection, { explicit: true, replaceOptions: true });
    if (mode && draft.interactionMode !== mode) store.getState().setInteractionMode(ref, mode);
  }
  return {
    threadRef,
    readDraft,
    sync,
    subscribeTurn: stockTurnHook(commands[command]?.startTurn, {
      fn: module[fn],
      tryPromise: module[tryPromise],
      catchCause: module[catchCause],
      failCause: module[failCause],
    }),
    createPortal,
    subscribeDraft: (callback) => store.subscribe?.(callback) ?? (() => {}),
  };
}

const emptyDraft = Object.freeze({});

// The patch lives only while the composer is mounted. It changes selection metadata.
function stockTurnHook(command, effect) {
  if (
    command?.label !== "environment-data:commands:thread:start-turn" ||
    !Object.values(effect).every((fn) => typeof fn === "function")
  ) {
    throw new Error("Unsupported T3 send command.");
  }
  const listeners = new Map();
  let original;
  const run = function (registry, request) {
    const input = request.input;
    const handler = listeners.get(request.environmentId + ":" + input.threadId);
    const send = original;
    if (
      !handler ||
      input.message?.role !== "user" ||
      input.manualContinuationOfRunId ||
      input.message.idleCompaction ||
      input.message.text?.trimStart().startsWith("/")
    )
      return send.call(command, registry, request);
    const attempt = effect.fn("Orchestrator.select")(function* (failure, tried, rejected) {
      const route = yield* effect.tryPromise({
        try: () => handler(input.modelSelection, failure, tried, rejected),
        catch: (e) => e,
      });
      const next = { ...input, ...route };
      if (input.bootstrap?.createThread)
        next.bootstrap = { ...input.bootstrap, createThread: { ...input.bootstrap.createThread, ...route } };
      const task = send.call(command, registry, { ...request, input: next });
      if (!route.modelSelection) return yield* task;
      tried.add(rowKey(route.modelSelection));
      return yield* effect.catchCause(task, (cause) => {
        const reasons = cause.reasons;
        const error = reasons?.length === 1 && reasons[0]._tag === "Fail" ? reasons[0].error : null;
        // Never replay an accepted or ambiguous submission.
        if (!error || error.accepted !== false || error.runId || !rejectionDelay(error)) return effect.failCause(cause);
        return attempt(error, tried, route.modelSelection);
      });
    });
    return attempt(null, new Set());
  };
  return (key, handler) => {
    if (!listeners.size) {
      original = command.run;
      command.run = run;
    }
    listeners.set(key, handler);
    return () => {
      if (listeners.get(key) === handler) listeners.delete(key);
      if (!listeners.size && command.run === run) command.run = original;
    };
  };
}
