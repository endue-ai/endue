/**
 * What an agent reaches on the browser stub (ADR 0745; fixtures and the dev page, never shipped), as
 * the core's studio.connectors.*, studio.connections.list and studio.devices.* answer: a connection
 * bound, turned on or off or taken off; an attached device made the default of its kind or
 * detached. The person has two connections; Miso's MacBook is attached to it.
 */
import {
  StubError,
  type StubHandlers,
  type StudioConnection,
  type StudioConnector,
} from "@endue-ai/bridge";
import type { StudioRecord } from "./studio-fixtures";

export function sampleConnections(): StudioConnection[] {
  return [
    { id: "conn_gmail", name: "Gmail (ada@example.com)", type: "gmail", status: "active" },
    { id: "conn_notion", name: "Notion", type: "notion", status: "active" },
  ];
}

export function resourceHandlers(
  find: (agentId: string) => StudioRecord,
  connections: StudioConnection[],
  gate: (caller: string | undefined) => void,
): StubHandlers {
  const binding = (record: StudioRecord, bindingId: string): StudioConnector => {
    const found = record.connectors?.find((c) => c.id === bindingId);
    if (!found) throw new StubError("not_found", "binding not found");
    return found;
  };
  const attached = (record: StudioRecord, deviceId: string) => {
    const found = record.rows?.devices.find((d) => d.id === deviceId && !d.workspace);
    if (!found) throw new StubError("not_found", "device not attached");
    return found;
  };
  let bound = 0;
  return {
    "studio.connectors.update": ({ agentId, bindingId, enabled }, caller) => {
      gate(caller);
      const connector = binding(find(agentId), bindingId);
      connector.enabled = enabled;
      return { connector: structuredClone(connector) };
    },
    "studio.connectors.remove": ({ agentId, bindingId }, caller) => {
      gate(caller);
      const record = find(agentId);
      binding(record, bindingId);
      record.connectors = (record.connectors ?? []).filter((c) => c.id !== bindingId);
      return { removed: true };
    },
    "studio.connections.list": (_params, caller) => {
      gate(caller);
      return { connections: structuredClone(connections) };
    },
    "studio.connectors.add": ({ agentId, connectionId }, caller) => {
      gate(caller);
      const record = find(agentId);
      const connection = connections.find((c) => c.id === connectionId);
      if (!connection) throw new StubError("not_found", "connection not found");
      if (record.connectors?.some((c) => c.connectionId === connectionId))
        throw new StubError("already_exists", "connection already bound");
      bound += 1;
      const made: StudioConnector = {
        id: `cbind_sample${bound}`,
        connectionId,
        enabled: true,
        name: connection.name,
        ...(connection.type ? { type: connection.type } : {}),
        status: connection.status ?? "active",
      };
      record.connectors = [...(record.connectors ?? []), made];
      return { connector: structuredClone(made) };
    },
    "studio.devices.default": ({ agentId, deviceId }, caller) => {
      gate(caller);
      const record = find(agentId);
      const device = attached(record, deviceId);
      for (const d of record.rows?.devices ?? [])
        if (!d.workspace && d.kind === device.kind) d.isDefault = d.id === deviceId;
      return { device: structuredClone(device) };
    },
    "studio.devices.remove": ({ agentId, deviceId }, caller) => {
      gate(caller);
      const record = find(agentId);
      attached(record, deviceId);
      if (record.rows) record.rows.devices = record.rows.devices.filter((d) => d.id !== deviceId);
      return { removed: true };
    },
  };
}
