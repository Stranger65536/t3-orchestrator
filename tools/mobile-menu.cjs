"use strict";

function withOrchestratorCommands(providers) {
  const commands = globalThis[Symbol.for("t3-orchestrator.mobile.v1")]?.commands;
  if (!commands?.length) return providers;
  const names = new Set(commands.map(command => command.name));
  const addCommands = (entries = []) => [
    ...entries.filter(command => !names.has(command.name)),
    ...commands,
  ];
  return providers.map(provider => ({
    ...provider,
    slashCommands: addCommands(provider.slashCommands),
    // Invalidate provider catalogs cached before these commands were advertised.
    ...(provider.catalogDigest && !provider.catalogDigest.endsWith(":t3o-menu-v1") ? {
      catalogDigest: provider.catalogDigest + ":t3o-menu-v1",
    } : {}),
    ...(provider.workspaceSnapshots ? {
      workspaceSnapshots: provider.workspaceSnapshots.map(snapshot => ({
        ...snapshot, slashCommands: addCommands(snapshot.slashCommands),
      })),
    } : {}),
  }));
}

function mobileMenuEdits() {
  const helperAnchor = "function withoutWorkspaceSnapshots(";
  const configStart = "function*(e){let{keybindingsConfig:t,currentProviders:";
  const snapshot = "O=e.workspaceSnapshotsOnDemand?withoutWorkspaceSnapshots(D,e.catalogsPerCwd,e.catalogDigests):D,ee=";
  const stream = "e=>tm(rpcInitialItems([ne.providers]),e),Ip((e,t)=>sameJsonValue(e,t))";
  const refresh = "if(e.workspaceSnapshotsOnDemand!==!0)return{providers:n};let c=e.usageLimitsCommand===!0?h7(n,yield*g.current):n;if(r===void 0||s===void 0)return{providers:withoutWorkspaceSnapshots(c)};let l=";
  const scoped = "return{providers:c.filter(e=>e.instanceId===r).map(t=>{let n=l&&e.machineCatalog===!0?machineCatalogNames(t):void 0;return{...t,models:[],slashCommands:n?.slashCommands??[],skills:n?.skills??[],...n===void 0?{}:{catalogDigest:machineCatalogDigest(t)},workspaceSnapshots:workspaceSnapshotOrCatalog(t,s,l)}})}";
  return [
    {from:helperAnchor,to:mobileMenuSource() + "\n" + helperAnchor},
    {from:configStart,to:configStart.replace("{let", "{yield*kl(()=>globalThis.__t3xServer?.start()??Promise.resolve());let")},
    {from:snapshot,to:"O=withOrchestratorCommands(e.workspaceSnapshotsOnDemand?withoutWorkspaceSnapshots(D,e.catalogsPerCwd,e.catalogDigests):D),ee="},
    {from:stream,to:"e=>tm(rpcInitialItems([ne.providers]),e.pipe(ap(withOrchestratorCommands))),Ip((e,t)=>sameJsonValue(e,t))"},
    {from:refresh,to:"if(e.workspaceSnapshotsOnDemand!==!0)return{providers:withOrchestratorCommands(n)};let c=e.usageLimitsCommand===!0?h7(n,yield*g.current):n;if(r===void 0||s===void 0)return{providers:withOrchestratorCommands(withoutWorkspaceSnapshots(c))};let l="},
    {from:scoped,to:"return{providers:withOrchestratorCommands(" + scoped.slice("return{providers:".length,-1) + ")}"},
  ];
}
function mobileMenuSource() {
  return withOrchestratorCommands.toString().replaceAll("\r\n","\n");
}

module.exports = { mobileMenuEdits, mobileMenuSource, withOrchestratorCommands };
