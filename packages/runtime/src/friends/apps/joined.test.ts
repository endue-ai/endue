// The owner's end with two friends, over a link that answers as told (ADR 0964).
import type { FriendMessage } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../../clock";
import type { Came } from "../link";
import { againOf, gapOf, SHARE_MOST } from "./end";
import { Joined } from "./joined";
import { evenOn, type Share } from "./shares";

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const list = (...texts: string[]) => ({ items: texts.map((text) => ({ text })) });
type Sent = { to: string } & Record<string, unknown>;

function owner(mine = true) {
  const clock = new ManualClock();
  const sent: Sent[] = [];
  const answers = new Map<string, Came>();
  const lines: string[] = [];
  const written = new Map<string, unknown>();
  const posted: { window: string; by?: string }[] = [];
  const [left, stuck] = [vi.fn(), vi.fn()];
  const pages = new Map([["local.list", new Set(["items"])]]);
  let tapped = false;
  const deps = {
    ctx: { ticker: clock, wall: () => 1_000_000 + clock.now() },
    link: {
      ask: async (to: string, message: FriendMessage) => {
        sent.push({ to, ...message });
        const came = answers.get(to) ?? { message: { kind: "ok" } };
        return { task: `t${sent.length}`, came: Promise.resolve(came as Came) };
      },
    },
    stores: {
      tap: () => {
        tapped = true;
        return () => {
          tapped = false;
        };
      },
      used: () => ({ values: {}, pages }),
      post: (window: string, message: { by?: string }) => posted.push({ window, ...message }),
      write: async (_: string, key: string, value: unknown) => void written.set(key, value),
      share: (_: string, message: { line: string }) => lines.push(message.line),
    },
    shares: { put: vi.fn(), states: vi.fn() },
    line: (names: string[]) => names.join(" · "),
    me: () => "하늘",
    left,
    stuck,
  };
  const share: Share = { id: "s", app: "local.list", name: "장보기", mine, keys: [], with: [] };
  const joined = new Joined(deps as never, share, list("우유"));
  const add = (id: string, name: string, slot: number) => {
    joined.offer({ id, name, slot, open: false }, evenOn(joined.now));
    joined.open(id);
  };
  const pass = async (ms: number) => {
    clock.advance(ms);
    await settle();
  };
  return {
    joined,
    add,
    sent,
    answers,
    lines,
    written,
    posted,
    left,
    stuck,
    pass,
    on: () => tapped,
  };
}

describe("an app of this person's with two friends", () => {
  it("what one changes goes on to the other, with whose it is", async () => {
    const { joined, add, sent, lines, written, posted } = owner();
    add("min", "민지", 0);
    add("ji", "지민", 1);
    expect(lines.at(-1)).toBe("하늘 · 민지 · 지민");
    expect(joined.take("min", { n: 1, on: 0, data: list("우유", "귤") })).toBe(true);
    await settle();
    expect(sent).toMatchObject([
      { to: "ji", kind: "app.change", data: list("우유", "귤"), by: "민지" },
    ]);
    expect(written.get("items")).toEqual(list("우유", "귤").items);
    expect(posted).toMatchObject([{ window: "local.list", by: "민지", touched: [1] }]);
    expect(joined.take("eve", { n: 1, on: 0, data: list() })).toBe(false);
  });

  it("goes on with the other when one leaves, and is over with the last", async () => {
    const { joined, add, answers, left, lines, on } = owner();
    add("min", "민지", 0);
    add("ji", "지민", 1);
    answers.set("ji", { message: { kind: "app.stop", share: "s" } });
    joined.take("min", { n: 1, on: 0, data: list("우유", "귤") });
    await settle();
    expect(left).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s" }),
      expect.objectContaining({ id: "ji" }),
    );
    expect(joined.drop("ji")).toBe(true);
    expect(lines.at(-1)).toBe("하늘 · 민지");
    expect(joined.drop("min")).toBe(false);
    joined.stop();
    expect(lines.at(-1)).toBe("");
    expect(on()).toBe(false);
  });

  it("does not send what is too much, says so once, and goes on when it fits again", async () => {
    const { joined, add, sent, stuck, pass } = owner();
    add("min", "민지", 0);
    const long = "가".repeat(SHARE_MOST / 3 - 60);
    joined.take("min", { n: 1, on: 0, data: list(long) });
    expect(sent).toHaveLength(0);
    add("ji", "지민", 1);
    joined.take("min", { n: 2, on: 0, data: list(long, "하나 더 있는 아주 긴 것 ".repeat(9)) });
    joined.take("min", { n: 3, on: 0, data: list(long, "하나 더 있는 아주 긴 것 ".repeat(8)) });
    await pass(0);
    expect(stuck.mock.calls.map(([, , why]) => why)).toEqual(["tooMuch"]);
    expect(sent.filter(({ to }) => to === "ji")).toHaveLength(0);
    joined.take("min", { n: 4, on: 0, data: list("우유") });
    await pass(0);
    expect(sent.filter(({ to }) => to === "ji")).toHaveLength(1);
  });
});

it("messages go more seldom the more there were, and after ones that did not arrive", () => {
  expect([1, 20, 21, 100, 101, 5000].map(gapOf)).toEqual([1000, 1000, 5000, 5000, 30_000, 30_000]);
  expect([1, 2, 3, 4, 9].map(againOf)).toEqual([30_000, 120_000, 600_000, 3_600_000, 3_600_000]);
});
