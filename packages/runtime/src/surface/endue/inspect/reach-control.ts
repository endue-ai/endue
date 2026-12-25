/**
 * How requests reach an agent, changed in the window's Studio inspector (ADR 0747), without a DOM:
 * a channel switched or disconnected after asking; Live turned off, or on after asking; MCP runs and
 * what they may use switched; a key of the agent's own issued, its secret held only until the person
 * closes it, and revoked after asking; and a value copied. After each change the agent and its
 * facets are read again (keepAgent), so the board follows.
 */
import type { StudioAgent } from "@endue-ai/bridge";
import type { StudioEditBridge, StudioReachBridge } from "../../../bridge/types";

/** What the key form holds: its name, and its expiry in days (0 for none). */
export interface KeyDraft {
  name: string;
  days: number;
}

export interface ReachState {
  /** What is on its way: `channel:<id>`, `live`, `mcp`, `key` or `key:<id>`; empty when nothing is. */
  busy: string;
  failure: string;
  /** The pairing or key whose Disconnect or Revoke was pressed: it asks before it goes. */
  removing?: string;
  /** Live's switch was turned on: it asks before the agent is public. */
  publishing: boolean;
  /** "Issue key" was pressed: the form shows. */
  issuing: boolean;
  draft: KeyDraft;
  /** The key just issued: its secret shows this once, until it is closed. */
  issued?: { name: string; secret: string };
  /** A key was just revoked. */
  revoked: boolean;
  /** What was just copied, and whether it was. */
  copied?: { what: string; ok: boolean };
}

export interface ReachControl {
  state(): ReachState;
  channel(pairingId: string, active: boolean): Promise<void>;
  askRemove(id: string | undefined): void;
  removeChannel(pairingId: string): Promise<void>;
  /** Ask before Live goes on, or stop asking. */
  publishing(on: boolean): void;
  live(enabled: boolean): Promise<void>;
  mcp(enabled: boolean): Promise<void>;
  assets(enabled: boolean): Promise<void>;
  issuing(on: boolean): void;
  /** The key form as the person fills it; nothing is drawn again. */
  type(field: keyof KeyDraft, value: string): void;
  issue(): Promise<void>;
  closeIssued(): void;
  revoke(keyId: string): Promise<void>;
  copy(what: string, value: string): Promise<void>;
}

const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
const FRESH: KeyDraft = { name: "", days: 0 };

export function reachControl(
  edit: StudioEditBridge,
  reach: StudioReachBridge,
  agentId: string,
  host: { kept(agent?: StudioAgent): Promise<void>; changed(): void },
): ReachControl {
  let s: ReachState = {
    busy: "",
    failure: "",
    publishing: false,
    issuing: false,
    draft: { ...FRESH },
    revoked: false,
  };
  const set = (next: Partial<ReachState>) => {
    s = { ...s, ...next };
    host.changed();
  };

  async function run(
    key: string,
    send: () => Promise<StudioAgent | undefined>,
    after: Partial<ReachState> = {},
  ) {
    if (s.busy) return;
    set({ busy: key, failure: "", revoked: false, copied: undefined });
    try {
      await host.kept(await send());
      set({ busy: "", ...after });
    } catch (reason) {
      set({ busy: "", failure: why(reason) });
    }
  }
  const quietly = (send: () => Promise<unknown>) => async () => {
    await send();
    return undefined;
  };

  return {
    state: () => s,
    channel: (pairingId, active) =>
      run(
        `channel:${pairingId}`,
        quietly(() => reach.channel(agentId, pairingId, active)),
      ),
    askRemove: (id) => set({ removing: id, failure: "", revoked: false }),
    removeChannel: (pairingId) =>
      run(
        `channel:${pairingId}`,
        quietly(() => reach.removeChannel(agentId, pairingId)),
        { removing: undefined },
      ),
    publishing: (on) => set({ publishing: on, failure: "" }),
    live: (enabled) =>
      run("live", () => edit.update(agentId, { liveEnabled: enabled }), { publishing: false }),
    mcp: (enabled) => run("mcp", () => edit.update(agentId, { mcpEnabled: enabled })),
    assets: (enabled) => run("mcp", () => edit.update(agentId, { mcpAssets: enabled })),
    issuing: (on) => set({ issuing: on, draft: { ...FRESH }, failure: "", revoked: false }),
    type(field, value) {
      s = { ...s, draft: { ...s.draft, [field]: field === "days" ? Number(value) || 0 : value } };
    },
    async issue() {
      const name = s.draft.name.trim();
      if (s.busy || !name) return;
      set({ busy: "key", failure: "", revoked: false, copied: undefined });
      try {
        const made = await reach.createKey(agentId, name, s.draft.days || undefined);
        await host.kept();
        set({
          busy: "",
          issuing: false,
          draft: { ...FRESH },
          issued: { name: made.key.name, secret: made.secret },
        });
      } catch (reason) {
        set({ busy: "", failure: why(reason) });
      }
    },
    closeIssued: () => set({ issued: undefined, copied: undefined }),
    revoke: (keyId) =>
      run(
        `key:${keyId}`,
        quietly(() => reach.revokeKey(agentId, keyId)),
        { removing: undefined, revoked: true },
      ),
    async copy(what, value) {
      const ok = await (globalThis.navigator?.clipboard?.writeText(value) ?? Promise.reject()).then(
        () => true,
        () => false,
      );
      set({ copied: { what, ok } });
    },
  };
}
