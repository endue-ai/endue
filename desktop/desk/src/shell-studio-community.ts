import type { BridgeClient } from "@endue-ai/bridge";
import type { StudioShellBridge } from "@endue-ai/runtime";

export function communityClient(core: BridgeClient): NonNullable<StudioShellBridge["community"]> {
  const scope = { permission: "studio:manage" } as const;
  return {
    lobbyView: (spaceId, before) => core.call("studio.lobby.view", { scope, spaceId, before }),
    lobbyPost: (spaceId, body, client_key) =>
      core.call("studio.lobby.post", { scope, spaceId, body, client_key }),
    lobbyRead: (spaceId, message_id) =>
      core.call("studio.lobby.read", { scope, spaceId, message_id }),
    wallList: (spaceId) => core.call("studio.wall.list", { scope, spaceId }),
    wallPost: (spaceId, body) => core.call("studio.wall.post", { scope, spaceId, body }),
    wallModerate: (spaceId, number, status, expected_revision) =>
      core.call("studio.wall.moderate", { scope, spaceId, number, status, expected_revision }),
    wallRemove: (spaceId, number) => core.call("studio.wall.remove", { scope, spaceId, number }),
  };
}
