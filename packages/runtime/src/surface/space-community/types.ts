import type { ResultOf } from "@endue-ai/bridge";

export interface CommunityClient {
  lobbyView(spaceId: string, before?: string): Promise<ResultOf<"studio.lobby.view">>;
  lobbyPost(
    spaceId: string,
    body: string,
    client_key: string,
  ): Promise<ResultOf<"studio.lobby.post">>;
  lobbyRead(spaceId: string, message_id: string): Promise<ResultOf<"studio.lobby.read">>;
  wallList(spaceId: string): Promise<ResultOf<"studio.wall.list">>;
  wallPost(spaceId: string, body: string): Promise<ResultOf<"studio.wall.post">>;
  wallModerate(
    spaceId: string,
    number: number,
    status: "visible" | "hidden",
    expected_revision: number,
  ): Promise<ResultOf<"studio.wall.moderate">>;
  wallRemove(spaceId: string, number: number): Promise<ResultOf<"studio.wall.remove">>;
}
