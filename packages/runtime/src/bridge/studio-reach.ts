/**
 * How requests reach an agent on the browser stub (ADR 0747; fixtures and the dev page, never
 * shipped), as the core's studio.channels.* and studio.keys.* answer and studio.agents.update
 * switches Live and MCP: a channel pairing turned on or off or removed; a key of the agent's own
 * issued, its secret answered once and to the shell alone, and revoked. Miso has a Slack pairing
 * and one key.
 */
import {
  StubError,
  type StubHandlers,
  type StudioAgentsUpdateParams,
  type StudioApiKey,
} from "@endue-ai/bridge";
import { EMPTY_ROWS, type StudioRecord } from "./studio-fixtures";

/** endue AI's platform, as the stub answers for it. */
const PLATFORM = "https://api.endue.ai";
/** Where an agent is called over HTTP, as the facets' apiEndpoint gives it. */
export const invokeEndpoint = (agentId: string) =>
  `${PLATFORM}/api/public/v1/agents/${agentId}/invoke`;

/** The expiries endue AI offers for a key, in days. */
const EXPIRIES = [30, 90, 365];

type ReachChange = Pick<
  StudioAgentsUpdateParams,
  "liveEnabled" | "liveListed" | "mcpEnabled" | "mcpAssets"
>;

/** Apply a change to Live or MCP; false when the change has neither. */
export function changeReach(record: StudioRecord, change: ReachChange): boolean {
  const { liveEnabled, liveListed, mcpEnabled, mcpAssets } = change;
  if ([liveEnabled, liveListed, mcpEnabled, mcpAssets].every((v) => v === undefined)) return false;
  if (liveEnabled !== undefined || liveListed !== undefined) {
    const live = record.settings.live ?? { enabled: false, listed: false };
    record.settings.live = {
      enabled: liveEnabled ?? live.enabled,
      listed: liveListed ?? live.listed ?? false,
    };
    record.agent.liveEnabled = record.settings.live.enabled;
  }
  if (mcpEnabled !== undefined || mcpAssets !== undefined) {
    const mcp = record.settings.mcp ?? { enabled: false, assets: false };
    const enabled = mcpEnabled ?? mcp.enabled;
    // Outputs and connectors go with a run only while runs are on, as endue AI keeps them.
    record.settings.mcp = { enabled, assets: enabled && (mcpAssets ?? mcp.assets) };
    record.agent.mcpEnabled = enabled;
  }
  return true;
}

export function reachHandlers(
  find: (agentId: string) => StudioRecord,
  gate: (caller: string | undefined) => void,
  now: () => string,
): StubHandlers {
  const rows = (record: StudioRecord) => {
    record.rows ??= structuredClone(EMPTY_ROWS);
    return record.rows;
  };
  const pairing = (record: StudioRecord, pairingId: string) => {
    const found = rows(record).channels.find((c) => c.id === pairingId);
    if (!found) throw new StubError("not_found", "channel pairing not found");
    return found;
  };
  let issued = 0;
  return {
    "studio.channels.update": ({ agentId, pairingId, active }, caller) => {
      gate(caller);
      const channel = pairing(find(agentId), pairingId);
      if (channel.status === "pending" || channel.status === "revoked")
        throw new StubError("invalid_params", `a ${channel.status} pairing is not switched`);
      channel.status = active ? "active" : "inactive";
      return { channel: structuredClone(channel) };
    },
    "studio.channels.remove": ({ agentId, pairingId }, caller) => {
      gate(caller);
      const record = find(agentId);
      pairing(record, pairingId);
      rows(record).channels = rows(record).channels.filter((c) => c.id !== pairingId);
      return { removed: true };
    },
    "studio.keys.create": ({ agentId, name, expiresInDays }, caller) => {
      gate(caller);
      if (caller !== "desk") throw new StubError("permission_denied", "only the shell makes keys");
      const record = find(agentId);
      const trimmed = name.trim();
      if (!trimmed || [...trimmed].length > 100)
        throw new StubError("invalid_params", "name must be 1 to 100 characters");
      if (expiresInDays !== undefined && !EXPIRIES.includes(expiresInDays))
        throw new StubError("invalid_params", "a key expires in 30, 90 or 365 days");
      issued += 1;
      const at = now();
      const key: StudioApiKey = {
        id: `key_stub${issued}`,
        name: trimmed,
        createdAt: at,
        ...(expiresInDays
          ? {
              expiresAt: new Date(Date.parse(at) + expiresInDays * 86_400_000)
                .toISOString()
                .replace(/\.\d{3}Z$/, "Z"),
            }
          : {}),
      };
      rows(record).apiKeys = [key, ...rows(record).apiKeys];
      return {
        key: structuredClone(key),
        secret: `sk_stub_${agentId.slice(-6)}${issued}`,
        endpoint: invokeEndpoint(agentId),
      };
    },
    "studio.keys.revoke": ({ agentId, keyId }, caller) => {
      gate(caller);
      const record = find(agentId);
      if (!rows(record).apiKeys.some((k) => k.id === keyId))
        throw new StubError("not_found", "key not found");
      rows(record).apiKeys = rows(record).apiKeys.filter((k) => k.id !== keyId);
      return { revoked: true };
    },
  };
}
