export function activate(t3x) {
  // Message-scoped, memory-only. Keep entries briefly for native retries.
  const pending = new Map();
  const key = (thread, message) => JSON.stringify([thread, message]);
  const context = (existing, thread, message) => {
    const record = pending.get(key(thread, message));
    if (!record || record.expires <= Date.now()) return existing;
    return [...existing, record.value];
  };
  globalThis.__t3oContext = context;
  const off = t3x.handle("route", ({ threadId, messageId, policy }) => {
    if (globalThis.__t3oContextVersion !== 1) throw new Error("Private routing requires the T3EX companion.");
    if (![threadId, messageId, policy].every((s) => typeof s === "string" && s.length))
      throw new Error("Invalid turn.");
    const now = Date.now();
    for (const [id, item] of pending) if (item.expires <= now) pending.delete(id);
    if (pending.size >= 512) pending.delete(pending.keys().next().value);
    pending.set(key(threadId, messageId), {
      expires: now + 86400000,
      value: { key: "t3_orchestrator", text: policy, updatedAt: new Date(now).toISOString() },
    });
    return true;
  });
  return () => {
    off();
    pending.clear();
    if (globalThis.__t3oContext === context) delete globalThis.__t3oContext;
  };
}
