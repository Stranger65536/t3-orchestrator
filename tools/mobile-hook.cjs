"use strict";
// Small adapters embedded in the two pinned T3 0.1.17 chunks. Keep the minified
// Effect bindings here. Selection, validation and policy writes live in mobile.mjs.
function userTurn(c) {
  return c.createdBy === "user" && ["web", "mobile"].includes(c.creationSource) &&
    !c.guestMessageId && !c.context?.guest && !c.notification && !c.scheduledTaskId &&
    !c.senderThreadId && !c.idleCompaction && !c.manualContinuationOfRunId &&
    !c.restartContinuationOfRunId && !c.usageLimitContinuationOfRunId &&
    !c.steerFollowUpOfRunId && !c.delegatedCompletion && !c.workflowScript;
}

function notice(threadId, id, ordinal, now, message, run = null) {
  return {
    type: "turn-item.updated", threadId, occurredAt: now,
    ...(run ? {runId: run.id, nodeId: run.rootNodeId} : {}),
    payload: {
      type: "system_notice", level: "info", id, threadId, ordinal, message,
      status: "completed", title: null, startedAt: now, completedAt: now, updatedAt: now,
      nodeId: run?.rootNodeId ?? null, runId: run?.id ?? null,
      providerThreadId: run?.providerThreadId ?? null, providerTurnId: null,
      nativeItemRef: null, parentItemId: null,
    },
  };
}

function pickerEvents(threadId, requestId, ordinal, now, question) {
  const nodeId = requestId + ":node";
  const {type: ignoredType, message, level, ...base} = notice(threadId, requestId + ":item", ordinal, now, "").payload;
  const event = (type, payload) => ({type, threadId, nodeId, occurredAt: now, payload});
  return [
    event("node.updated", {
      id: nodeId, threadId, runId: null, parentNodeId: null, rootNodeId: nodeId,
      kind: "user_input_request", status: "waiting", countsForRun: false,
      providerThreadId: null, providerTurnId: null, nativeItemRef: null,
      runtimeRequestId: requestId, checkpointScopeId: null, startedAt: now, completedAt: null,
    }),
    event("runtime-request.updated", {
      id: requestId, nodeId, providerTurnId: null, nativeRequestRef: null,
      kind: "user_input", status: "pending", responseCapability: {type:"message"},
      createdAt: now, resolvedAt: null,
    }),
    event("turn-item.updated", {
      ...base,
      type: "user_input_request", status: "waiting", nodeId, completedAt: null,
      requestId, questions: [question], responseMode: "message",
    }),
  ];
}

function* orchestratorCall(command, thread, item) {
  const bridge = globalThis[Symbol.for("t3-orchestrator.mobile.v1")];
  const fail = cause => new OrchestratorDispatchError({commandId: command.commandId, commandType: command.type, cause});
  if (!bridge) return yield* fail("Enable T3 Orchestrator to use this picker.");
  const settings = yield* P.getSettings.pipe(El);
  const providers = t3oProviders ? (yield* t3oProviders).filter(provider =>
    !instanceDisabledForProject(settings, thread.projectId, provider.instanceId)) : [];
  return yield* ml({
    try: () => bridge.handle(command, thread, providers, item),
    catch: error => fail(error.message),
  });
}

function* orchestratorTurn(command, events, effects) {
  if (!userTurn(command) || !globalThis[Symbol.for("t3-orchestrator.mobile.v1")])
    return yield* Jt(command, events, effects);
  const text = command.text?.trim() ?? "";
  const picker = /^\/t3-orchestrator-(mode|preset)$/.test(text) && !command.attachments?.length;
  if (!picker && (command.creationSource !== "mobile" || text.startsWith("/") ||
      ["steer_active", "restart_active"].includes(command.dispatchMode.type)))
    return yield* Jt(command, events, effects);
  const snapshot = yield* _e(command.threadId, events);
  const thread = snapshot.thread;
  if (thread.archivedAt !== null || thread.deletedAt !== null)
    return yield* new OrchestratorDispatchError({commandId:command.commandId, commandType:command.type, cause:"Open an active thread."});
  const send = emit(events, command);
  if (picker && snapshot.runtimeRequests.some(r => r.status === "pending" && r.id.startsWith("t3o:")))
    return yield* new OrchestratorDispatchError({commandId:command.commandId, commandType:command.type, cause:"Answer or cancel the open Orchestrator picker first."});
  const result = yield* orchestratorCall(command, thread);
  if (picker) {
    const now = yield* ef;
    for (const event of pickerEvents(thread.id, "t3o:" + command.commandId, yield* nextTurnItemOrdinal(snapshot), now, result.question))
      yield* send(event);
    return;
  }
  if (thread.interactionMode !== result.interactionMode)
    yield* send({type:"thread.interaction-mode-updated", threadId:thread.id, providerInstanceId:thread.providerInstanceId,
      occurredAt:yield* ef, payload:{...thread, interactionMode:result.interactionMode, updatedAt:yield* ef}});
  const routed = result.modelSelection ? {...command, modelSelection:result.modelSelection} : command;
  const output = yield* Jt(routed, events, effects);
  const emitted = yield* Zm(events);
  const run = emitted.find(e => e.type === "run.created" && e.payload.userMessageId === command.messageId)?.payload;
  if (run) {
    const ordinal = Math.max(yield* nextTurnItemOrdinal(snapshot),
      ...emitted.filter(e => e.type === "turn-item.updated").map(e => e.payload.ordinal + 1));
    yield* send(notice(thread.id, "t3o:start:" + run.id, ordinal, yield* ef, result.label, run));
    if (t3oRuns.size >= 1024) t3oRuns.delete(t3oRuns.keys().next().value);
    t3oRuns.set(run.id, result.label);
  }
  return output;
}

function* orchestratorAnswer(command, context, events, effects) {
  const {request, node, item} = context;
  const reject = cause => new OrchestratorDispatchError({commandId:command.commandId, commandType:command.type, cause});
  if (!userTurn(command) || !node || item?.type !== "user_input_request" || item.requestId !== request.id ||
      request.nodeId !== request.id + ":node" || command.attachmentsByQuestionId && Object.keys(command.attachmentsByQuestionId).length)
    return yield* reject("Answer the Orchestrator picker directly, without attachments.");
  const thread = yield* Ht(command);
  yield* Ut(command, thread.handoff);
  const result = command.decision === "cancel" || command.decision === "decline"
    ? {cancelled:true} : yield* orchestratorCall(command, thread, item);
  const now = yield* ef, send = emit(events, command);
  const status = result.cancelled ? "cancelled" : "completed";
  const update = (type, payload) => send({type, threadId:thread.id, nodeId:node.id, occurredAt:now, payload});
  yield* update("runtime-request.updated", {...request,status:"resolved",resolvedAt:now, answers:command.answers ?? {}});
  yield* update("node.updated", {...node,status,completedAt:now});
  yield* update("turn-item.updated", {...item,status,completedAt:now,updatedAt:now,
    ...result.cancelled ? {} : {questionAnswer:{requestId:request.id,answers:command.answers,
      attachmentsByQuestionId:{}, questionTextById:{[item.questions[0].id]:item.questions[0].question}}}});
  if (!result.cancelled && thread.interactionMode !== result.interactionMode)
    yield* Ct({type:"thread.interaction-mode.set",threadId:thread.id,commandId:command.commandId,
      interactionMode:result.interactionMode}, events, effects);
  const message = result.cancelled ? "Cancelled. Setup unchanged." : result.label + " · Applies to the next turn.";
  yield* send(notice(thread.id, request.id + ":result", yield* nextTurnItemOrdinal({thread}), now, message));
}

function* recoverQuotaRun(event, store, management, settings) {
  const bridge = globalThis[Symbol.for("t3-orchestrator.mobile.v1")];
  if (!bridge?.recover || !t3oProviders || event.type !== "run.updated" ||
      event.payload.status !== "failed") return;
  const { threadId } = event;
  const { thread, runs, turnItems, runtimeRequests } = yield* store.getThreadRecords(
    threadId, ["runs", "turnItems", "runtimeRequests"], {turnItemTypes:["error"]});
  const run = zy(runs);
  if (run?.id !== event.payload.id || run.status !== "failed" ||
      thread.archivedAt !== null || thread.deletedAt !== null ||
      thread.settledOverride === "settled" || thread.handoff ||
      (thread.snoozedUntil != null && Date.parse(thread.snoozedUntil) > Date.now()) ||
      runs.some(item => ["queued", "preparing", "starting", "running", "waiting"].includes(item.status)) ||
      runtimeRequests.some(request => request.status === "pending")) return;
  const failure = Iy(run, turnItems);
  if (failure?.class !== "usage_limit") return;
  const config = yield* settings.getSettings;
  const providers = (yield* t3oProviders).filter(provider =>
    !instanceDisabledForProject(config, thread.projectId, provider.instanceId));
  const modelSelection = yield* ml({
    try: () => bridge.recover(thread, run.modelSelection, failure, providers),
    catch: error => error,
  });
  if (!modelSelection) return;
  const id = "t3o:quota-resume:" + run.id;
  yield* management.dispatch({
    type: "message.dispatch",
    commandId: zr.make(id),
    messageId: Di.make(id),
    threadId,
    manualContinuationOfRunId: run.id,
    modelSelection,
    text: "Continue where you left off.",
    attachments: [],
    dispatchMode: {type:"start_immediately"},
    createdBy: "agent",
    creationSource: "server",
  });
}

const source = fn => fn.toString().replaceAll("\r\n","\n");
function runtimeEdits() {
  const layer = "zS=Y(`orchestrationV2.Orchestrator.layer`)(function*(){";
  const answer = "if(m.responseCapability.type===`not_resumable`)return yield*new OrchestratorDispatchError";
  const terminal = "...t.terminal.status===`completed`&&t.terminal.reason!==void 0?[";
  return [
    {from:"getProviders:Zm(M),refresh:t=>Ce(t)",to:"getProviders:(t3oProviders=Zm(M)),refresh:t=>Ce(t)"},
    {from:layer,to:layer+"\n"+[userTurn,pickerEvents,orchestratorCall,orchestratorTurn,orchestratorAnswer].map(source).join("\n")+"\n"},
    ...["withoutGuestAttribution(u)","_"].map(value => ({
      from:"v=yield*Jt("+value+",p,m)", to:"v=yield*orchestratorTurn("+value+",p,m)",
    })),
    {from:answer,to:'if(m.id.startsWith("t3o:"))return yield*orchestratorAnswer(t,p,u,f);'+answer},
    {from:terminal,to:'...t.terminal.status==="completed"&&t3oRuns.has(t.run.id)?[{id:yield*allocateEventId(),...notice(t.run.threadId,"t3o:end:"+t.run.id,t.run.ordinal*100+99,u,t3oRuns.get(t.run.id),t.run)}]:[],'+terminal},
    {from:"function threadCreateInitialMessage(t){",to:"var t3oProviders;const t3oRuns=new Map();\n"+source(notice)+"\nfunction threadCreateInitialMessage(t){"},
  ];
}

function quotaEdits() {
  const worker = "return yield*h2(fp(f.streamDomainEvents,t=>affectsLimitRecovery(t)?m.invalidate:Q)),";
  const persistHandoff = 'let f=yield*ef;yield*u.write({events:[{id:yield*m.allocate.event({threadId:z.thread.id}),type:`context-handoff.updated`,threadId:z.thread.id,runId:B.id,providerInstanceId:B.providerInstanceId,occurredAt:f,payload:{...t,updatedAt:f}}]})';
  return [
    {from:"function limitRecoveryCommand(", to:source(recoverQuotaRun)+"\nfunction limitRecoveryCommand("},
    {from:worker, to:'return yield*h2(fp(f.streamDomainEvents,event=>V(function*(){yield*recoverQuotaRun(event,t,u,p)}).pipe(Ts(cause=>$("t3-orchestrator.quota-resume.failed",{threadId:event.threadId,cause}))))),'+worker.slice("return ".length)},
    {from:"persist=p=>ff(f,f=>t.persist({...f,...u===void 0?{}:{delivery:",
      to:'persist=(p,state)=>ff(f,f=>t.persist({...f,...state===void 0?{}:{status:state},...u===void 0?{}:{delivery:'},
    {from:"yield*t.inject({messages:S.messages,context:S.context})",
      to:'yield*t.inject({messages:S.messages,context:S.context}).pipe(ho(()=>persist("pending","failed")))'},
    {from:"unsent:ff(f,t.persist,{discard:!0}),inlineHandoffs:f",
      to:'unsent:ff(f,handoff=>t.persist({...handoff,status:"failed"}),{discard:!0}),inlineHandoffs:f'},
    {from:persistHandoff,to:persistHandoff.replace("yield*u.write", `const state=t.status==="failed"?"failed":
      t.delivery?.status==="inline"||t.delivery?.status==="injected"?"completed":null;
      const item=state===null?null:yield*w.getTurnItem({threadId:z.thread.id,
        itemId:m.derive.runSignalTurnItem({runId:t.targetRunId,signal:"context-handoff:"+t.id})});
      yield*u.write`).replace("updatedAt:f}}]", `updatedAt:f}},
      ...item?.type==="handoff"&&item.runId===B.id&&item.status!==state?[{
        id:yield*m.allocate.event({threadId:z.thread.id}),type:"turn-item.updated",threadId:z.thread.id,
        runId:B.id,providerInstanceId:B.providerInstanceId,occurredAt:f,
        payload:{...item,status:state,completedAt:f,updatedAt:f},
      }]:[]]`)},
  ];
}

module.exports = { runtimeEdits, quotaEdits, pickerEvents, userTurn, notice, orchestratorCall,
  orchestratorTurn, orchestratorAnswer, recoverQuotaRun };
