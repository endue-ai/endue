import type { BridgeClient } from "@endue-ai/bridge";
import type { StudioShellBridge } from "@endue-ai/runtime";
export function workClient(core: BridgeClient): NonNullable<StudioShellBridge["work"]> {
  const scope = { permission: "studio:manage" } as const;
  return {
    access: (spaceId, fields) => core.call("studio.work.access", { ...fields, spaceId, scope }),
    list: (spaceId, fields) => core.call("studio.work.list", { ...fields, spaceId, scope }),
    get: (spaceId, fields) => core.call("studio.work.get", { ...fields, spaceId, scope }),
    create: (spaceId, fields) => core.call("studio.work.create", { ...fields, spaceId, scope }),
    start: (spaceId, fields) => core.call("studio.work.start", { ...fields, spaceId, scope }),
    run: (spaceId, fields) => core.call("studio.work.run", { ...fields, spaceId, scope }),
    command: (spaceId, fields) => core.call("studio.work.command", { ...fields, spaceId, scope }),
    cost: (spaceId, fields) => core.call("studio.work.cost", { ...fields, spaceId, scope }),
    history: (spaceId, fields) => core.call("studio.work.history", { ...fields, spaceId, scope }),
    attention: (spaceId, fields) =>
      core.call("studio.work.attention", { ...fields, spaceId, scope }),
    resolve: (spaceId, fields) => core.call("studio.work.resolve", { ...fields, spaceId, scope }),
    results: (spaceId, fields) => core.call("studio.work.results", { ...fields, spaceId, scope }),
    result: (spaceId, fields) => core.call("studio.work.result", { ...fields, spaceId, scope }),
    version: (spaceId, fields) => core.call("studio.work.version", { ...fields, spaceId, scope }),
    accept: (spaceId, fields) => core.call("studio.work.accept", { ...fields, spaceId, scope }),
    clear: (spaceId, fields) => core.call("studio.work.clear", { ...fields, spaceId, scope }),
    analytics: (spaceId, fields) =>
      core.call("studio.work.analytics", { ...fields, spaceId, scope }),
    audit: (spaceId, fields) => core.call("studio.work.audit", { ...fields, spaceId, scope }),
  };
}
