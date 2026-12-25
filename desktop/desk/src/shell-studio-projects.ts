import type { BridgeClient } from "@endue-ai/bridge";
import type { StudioShellBridge } from "@endue-ai/runtime";

export function projectClient(core: BridgeClient): NonNullable<StudioShellBridge["projects"]> {
  const scope = { permission: "studio:manage" } as const;
  return {
    list: (spaceId, fields) => core.call("studio.projects.list", { ...fields, spaceId, scope }),
    get: (spaceId, fields) => core.call("studio.projects.get", { ...fields, spaceId, scope }),
    create: (spaceId, fields) => core.call("studio.projects.create", { ...fields, spaceId, scope }),
    update: (spaceId, fields) => core.call("studio.projects.update", { ...fields, spaceId, scope }),
    close: (spaceId, fields) => core.call("studio.projects.close", { ...fields, spaceId, scope }),
    tickets: (spaceId, fields) =>
      core.call("studio.projects.tickets", { ...fields, spaceId, scope }),
    ticket: (spaceId, fields) => core.call("studio.projects.ticket", { ...fields, spaceId, scope }),
    createTicket: (spaceId, fields) =>
      core.call("studio.projects.createTicket", { ...fields, spaceId, scope }),
    startTicket: (spaceId, fields) =>
      core.call("studio.projects.startTicket", { ...fields, spaceId, scope }),
    closeTicket: (spaceId, fields) =>
      core.call("studio.projects.closeTicket", { ...fields, spaceId, scope }),
    assignTicket: (spaceId, fields) =>
      core.call("studio.projects.assignTicket", { ...fields, spaceId, scope }),
    events: (spaceId, fields) => core.call("studio.projects.events", { ...fields, spaceId, scope }),
    queue: (spaceId, fields) => core.call("studio.projects.queue", { ...fields, spaceId, scope }),
    setQueue: (spaceId, fields) =>
      core.call("studio.projects.setQueue", { ...fields, spaceId, scope }),
    setPlan: (spaceId, fields) =>
      core.call("studio.projects.setPlan", { ...fields, spaceId, scope }),
    dispute: (spaceId, fields) =>
      core.call("studio.projects.dispute", { ...fields, spaceId, scope }),
  };
}
