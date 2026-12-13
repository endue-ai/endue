/**
 * What an agent reaches, changed in the window's Studio inspector (ADR 0745), without a DOM: a
 * connector switched, taken off after asking, one of the person's connections added; an attached
 * device made the default of its kind or detached after asking. The values shown are the facets
 * the window read; after each change they are read again (keepAgent), so the board follows.
 */
import type { StudioConnection } from "@endue-ai/bridge";
import type { StudioResourcesBridge } from "../../../bridge/types";

export interface ResourcesState {
  /** What is on its way: a connector's or a device's key; empty when nothing is. */
  busy: string;
  failure: string;
  /** The connector or device whose Remove was pressed: it asks before it goes. */
  removing?: string;
  /** "+ Add" was pressed: the person's connections show. */
  adding: boolean;
  connections: { state: "reading" | "read" | "failed"; items: StudioConnection[]; failure: string };
}

export interface ResourcesControl {
  state(): ResourcesState;
  connector(bindingId: string, enabled: boolean): Promise<void>;
  askRemove(id: string | undefined): void;
  removeConnector(bindingId: string): Promise<void>;
  adding(on: boolean): void;
  add(connectionId: string): Promise<void>;
  makeDefault(deviceId: string): Promise<void>;
  removeDevice(deviceId: string): Promise<void>;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function resourcesControl(
  resources: StudioResourcesBridge,
  agentId: string,
  host: { kept(): Promise<void>; changed(): void },
): ResourcesControl {
  let s: ResourcesState = {
    busy: "",
    failure: "",
    adding: false,
    connections: { state: "reading", items: [], failure: "" },
  };
  const set = (next: Partial<ResourcesState>) => {
    s = { ...s, ...next };
    host.changed();
  };

  async function run(
    key: string,
    send: () => Promise<unknown>,
    after: Partial<ResourcesState> = {},
  ) {
    if (s.busy) return;
    set({ busy: key, failure: "" });
    try {
      await send();
      await host.kept();
      set({ busy: "", ...after });
    } catch (reason) {
      set({ busy: "", failure: why(reason) });
    }
  }

  async function readConnections() {
    set({ connections: { ...s.connections, state: "reading", failure: "" } });
    try {
      set({ connections: { state: "read", items: await resources.connections(), failure: "" } });
    } catch (reason) {
      set({ connections: { state: "failed", items: [], failure: why(reason) } });
    }
  }

  return {
    state: () => s,
    connector: (bindingId, enabled) =>
      run(`connector:${bindingId}`, () => resources.connector(agentId, bindingId, enabled)),
    askRemove: (id) => set({ removing: id, failure: "" }),
    removeConnector: (bindingId) =>
      run(`connector:${bindingId}`, () => resources.removeConnector(agentId, bindingId), {
        removing: undefined,
      }),
    adding(on) {
      set({ adding: on, failure: "" });
      if (on) void readConnections();
    },
    add: (connectionId) =>
      run(`add:${connectionId}`, () => resources.addConnector(agentId, connectionId), {
        adding: false,
      }),
    makeDefault: (deviceId) =>
      run(`device:${deviceId}`, () => resources.defaultDevice(agentId, deviceId)),
    removeDevice: (deviceId) =>
      run(`device:${deviceId}`, () => resources.removeDevice(agentId, deviceId), {
        removing: undefined,
      }),
  };
}
