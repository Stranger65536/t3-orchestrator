// T3X exposes the composer anchor but no model-aware draft writer. These three
// exports come from the T3 Code 0.1.17 bundle targeted by this release.
const composerModule = "/assets/ownerWindow-C16ireSR.js";

function composerBridge(module) {
  const store = module.as;
  const scopeKey = module.mO;
  const createPortal = module.hR?.()?.createPortal;
  const state = store?.getState?.();
  const required = ["setModelSelection", "setInteractionMode", "setPrompt", "getDraftIdByRef"];
  if (typeof scopeKey !== "function" || typeof createPortal !== "function"
      || !state?.draftsByThreadKey || required.some((key) => typeof state[key] !== "function")) {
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
    return state.draftsByThreadKey[scopeKey(ref)] ?? state.draftsByThreadKey[state.getDraftIdByRef(ref)] ?? emptyDraft;
  }

  function stage(ref, turn) {
    const state = store.getState();
    const { parent, interaction, prompt } = turn;
    const previous = readDraft(ref).modelSelectionByProvider?.[parent.instanceId];
    const options = new Map(previous?.model === parent.model ? previous.options?.map(({ id, value }) => [id, value]) : []);
    for (const [id, value] of Object.entries(parent.options)) options.set(id, value);
    state.setModelSelection(ref, {
      instanceId: parent.instanceId,
      model: parent.model,
      options: [...options].map(([id, value]) => ({ id, value })),
    }, { explicit: true, replaceOptions: true });
    const draft = readDraft(ref);
    const selected = draft.modelSelectionByProvider?.[draft.activeProvider];
    if (selected?.instanceId !== parent.instanceId || selected.model !== parent.model
        || Object.entries(parent.options).some(([id, value]) => !selected.options?.some((item) => item.id === id && item.value === value))) {
      throw new Error("T3 did not retain the requested model and options.");
    }
    state.setInteractionMode(ref, interaction);
    state.setPrompt(ref, prompt);
    const prepared = readDraft(ref);
    if (prepared.prompt !== prompt || prepared.interactionMode !== interaction) {
      throw new Error("T3 did not retain the prepared prompt and interaction mode.");
    }
  }

  return { threadRef, readDraft, stage, createPortal, subscribeDraft: (callback) => store.subscribe?.(callback) ?? (() => {}) };
}

const emptyDraft = Object.freeze({});
