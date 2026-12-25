/** Who wants to be a friend is asked about once, a few at a time, and gone when answered elsewhere. */
import type { BridgeEvent, FriendsStatus } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { Ask } from "../eris/asks";
import { mountKnowing } from "./knowing";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const one = (handle: string, name?: string) => ({
  id: `did:wba:endue.id:agents:${handle}`,
  handle,
  at: "2026-12-24T05:00:00Z",
  ...(name ? { name } : {}),
});

function knowing(first: Partial<FriendsStatus>) {
  const none: FriendsStatus = { state: "on", friends: [], waiting: [], asked: [] };
  let status = { ...none, me: { handle: "sky", name: "하늘" }, ...first } as FriendsStatus;
  let heard: (event: BridgeEvent) => void = () => {};
  const asked = new Map<string, Ask>();
  const answer = vi.fn(async (_id: string, _accept: boolean) => {});
  const [tell, met, nobody, stands] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const off = mountKnowing(
    {
      store: { get: () => ({ lang: "ko" }) } as never,
      asks: {
        add: (ask: Ask) => void asked.set(ask.id, ask),
        drop: (id: string) => void asked.delete(id),
        has: (id: string) => asked.has(id),
      } as never,
      link: { status: async () => status, answer },
      tell,
      met,
      nobody,
      status: stands,
    },
    {
      onEvent: (listener) => {
        heard = listener;
        return () => {};
      },
    },
  );
  const change = async (next: Partial<FriendsStatus>, known?: string) => {
    status = { ...status, ...next };
    heard({ event: "friends.changed", data: known ? { known } : {} });
    await settle();
  };
  return { asked, answer, tell, met, nobody, change, off, lines: () => [...asked.values()] };
}

describe("a friend's request", () => {
  it("is asked with who it is, and the answer goes back", async () => {
    const k = knowing({ waiting: [one("jimin", "지민"), one("mina")] });
    await settle();
    expect(k.lines().map((ask) => ask.line)).toEqual([
      "지민 님(@jimin)의 Eris가 이어지고 싶어 해요. 받을까요? 약속을 잡을 때 서로 비어 있는 시간을 알려 줘요.",
      "mina 님(@mina)의 Eris가 이어지고 싶어 해요. 받을까요? 약속을 잡을 때 서로 비어 있는 시간을 알려 줘요.",
    ]);
    await k.lines()[0]?.yes?.();
    await k.lines()[1]?.no?.();
    expect(k.answer.mock.calls).toEqual([
      ["did:wba:endue.id:agents:jimin", true],
      ["did:wba:endue.id:agents:mina", false],
    ]);
  });

  it("is one of three at most: a stranger with many handles fills no screen", async () => {
    const k = knowing({ waiting: ["a", "b", "c", "d", "e"].map((h) => one(h)) });
    await settle();
    expect(k.asked.size).toBe(3);
    // One was answered in Settings: its question goes, and the next is asked.
    await k.change({ waiting: ["b", "c", "d", "e"].map((h) => one(h)) });
    expect(k.lines().map((ask) => ask.id)).toEqual(
      ["b", "c", "d"].map((h) => `held:friend-request-${h}`),
    );
    await k.change({ state: "off" });
    expect(k.asked.size).toBe(0);
  });

  it("accepted is told once, by name, and the calendar is asked about then", async () => {
    const k = knowing({});
    await settle();
    expect(k.met).not.toHaveBeenCalled();
    const { id } = one("jimin");
    const friends = [{ ...one("jimin", "지민"), since: "2026-12-24T05:00:00Z", freeTimes: true }];
    await k.change({ friends: friends as never }, id);
    expect(k.tell.mock.calls).toEqual([
      ["지민 님과 이어졌어요. 이제 “지민이랑 저녁 약속 잡아 줘”라고 말해 보세요.", false],
    ]);
    expect(k.met).toHaveBeenCalledOnce();
    await k.change({});
    expect(k.tell).toHaveBeenCalledOnce();
  });

  it("without a handle there is nobody to ask, and what waited is let go", async () => {
    const k = knowing({});
    await settle();
    expect(k.nobody).not.toHaveBeenCalled();
    await k.change({ me: undefined, state: "off" } as never);
    expect(k.nobody).toHaveBeenCalledOnce();
  });
});
