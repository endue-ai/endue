import { StubError, type StudioLobbyMessage, type StudioWallNote } from "@endue-ai/bridge";
import type { CommunityClient } from "../surface/space-community/types";

/** Browser development fixture. The installed shell uses the authenticated platform client. */
export function fixtureCommunity(authorize: (space: string) => Promise<void>): CommunityClient {
  const spaces = new Map<
    string,
    {
      messages: StudioLobbyMessage[];
      keys: Map<string, StudioLobbyMessage>;
      cursor?: string;
      notes: StudioWallNote[];
      next: number;
    }
  >();
  async function state(id: string) {
    await authorize(id);
    let s = spaces.get(id);
    if (!s) {
      s = { messages: [], keys: new Map(), notes: [], next: 1 };
      spaces.set(id, s);
    }
    return s;
  }
  function find(notes: StudioWallNote[], n: number) {
    const note = notes.find((x) => x.number === n);
    if (!note) throw new StubError("not_found", "Wall note not found.");
    return note;
  }
  return {
    async lobbyView(id, before) {
      const s = await state(id),
        end = before ? s.messages.findIndex((m) => m.id === before) : s.messages.length;
      if (end < 0) throw new StubError("not_found", "Lobby message not found.");
      return {
        space_id: id,
        items: structuredClone(s.messages.slice(Math.max(0, end - 30), end)),
        can_post: true,
        unread_count: 0,
        has_more: end > 30,
        last_read_message_id: s.cursor,
      };
    },
    async lobbyPost(id, body, key) {
      const s = await state(id),
        old = s.keys.get(key);
      if (old) return { message: structuredClone(old), replayed: true };
      const message = {
        id: "lb_" + s.next++,
        space_id: id,
        body,
        created_at: new Date().toISOString(),
        author: { kind: "user", is_self: true },
      };
      s.messages.push(message);
      s.keys.set(key, message);
      return { message: structuredClone(message), replayed: false };
    },
    async lobbyRead(id, message_id) {
      const s = await state(id);
      if (
        s.messages.findIndex((m) => m.id === message_id) >
        s.messages.findIndex((m) => m.id === s.cursor)
      )
        s.cursor = message_id;
      return { last_read_message_id: s.cursor };
    },
    async wallList(id) {
      return {
        items: structuredClone((await state(id)).notes),
        can_moderate: true,
        can_write: true,
      };
    },
    async wallPost(id, body) {
      const s = await state(id),
        number = s.next++;
      const note = {
        number,
        id: "note_" + number,
        author: { type: "member", name: "Member" },
        status: "visible",
        revision: 1,
        can_delete: true,
        body,
        created_at: new Date().toISOString(),
      };
      s.notes.unshift(note);
      return structuredClone(note);
    },
    async wallModerate(id, n, status, revision) {
      const note = find((await state(id)).notes, n);
      if (note.revision !== revision)
        throw new StubError("already_exists", "The wall note has changed.");
      note.status = status;
      note.revision++;
      return structuredClone(note);
    },
    async wallRemove(id, n) {
      const s = await state(id);
      find(s.notes, n);
      s.notes = s.notes.filter((x) => x.number !== n);
      return { number: n, deleted: true };
    },
  };
}
