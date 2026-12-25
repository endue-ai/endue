import { describe, expect, it } from "vitest";
import { same } from "./merge";
import { type Change, type Data, type Kept, lasting, Side } from "./side";

const row = (text: string, done = false) => ({ text, done });
const LIST = [row("우유"), row("달걀 한 판"), row("대파"), row("두부 두 모")];
const items = (side: Side) => side.now.items as Array<{ text: string; done: boolean }>;

/** Two ends whose messages wait until they are let through, and may be lost. */
function pair(data: Data = { items: LIST }) {
  interface Going {
    to: () => Side;
    change: Change;
    done(took: boolean): void;
  }
  const going: Going[] = [];
  let count = 0;
  const wire = (to: () => Side) => (change: Change) => {
    count += 1;
    return new Promise<boolean>((done) =>
      going.push({ to, change: JSON.parse(JSON.stringify(change)), done }),
    );
  };
  const ends: { owner: Side; guest: Side } = {} as never;
  ends.owner = Side.start({ owner: true, send: wire(() => ends.guest) }, data);
  ends.guest = Side.start({ owner: false, send: wire(() => ends.owner) }, data);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** The desk of an end starts again with what is kept of it (`end.ts`), and says what it has. */
  const restart = async (end: "owner" | "guest") => {
    const { now, n, had } = ends[end].kept();
    const { sent, taken } = lasting(ends[end].kept());
    ends[end].stop();
    const other = end === "owner" ? "guest" : "owner";
    ends[end] = new Side(
      { owner: end === "owner", send: wire(() => ends[other]) },
      { now, n: n + 1000, sent, taken, had, even: true, fresh: false },
    );
    ends[end].stale();
    await settle();
  };
  /** Let the `at`th message through; `lost` ones never come, `unheard` ones come but nobody knows. */
  const pass = async (at = 0, how: "taken" | "lost" | "unheard" = "taken") => {
    const [message] = going.splice(at, 1);
    if (!message) return;
    if (how !== "lost") message.to().take(message.change);
    message.done(how === "taken");
    await settle();
  };
  const all = async () => {
    for (let i = 0; going.length > 0 && i < 100; i += 1) await pass();
    expect(going).toHaveLength(0);
  };
  return { ends, going, pass, all, restart, sent: () => count, settle };
}

describe("an app used by two", () => {
  it("what one changes the other has, in one message", async () => {
    const { ends, all, sent } = pair();
    ends.guest.set({ items: [row("우유", true), ...LIST.slice(1)] });
    await all();
    expect(ends.owner.now).toEqual(ends.guest.now);
    expect(items(ends.owner)[0]?.done).toBe(true);
    expect(sent()).toBe(1);
  });

  it("a burst goes as the first and the last", async () => {
    const { ends, all, sent } = pair({ text: "" });
    for (let i = 1; i <= 20; i += 1) ends.owner.set({ text: "가".repeat(i) });
    await all();
    expect(ends.guest.now).toEqual({ text: "가".repeat(20) });
    expect(sent()).toBe(2);
  });

  it("a tick that is taken back stays taken back", async () => {
    const { ends, all, pass } = pair();
    ends.guest.set({ items: [row("우유", true), ...LIST.slice(1)] });
    await pass();
    ends.guest.set({ items: LIST });
    await all();
    expect(ends.owner.now).toEqual({ items: LIST });
    expect(ends.guest.now).toEqual({ items: LIST });
  });

  it("both change at the same moment, and go on while it crosses", async () => {
    const { ends, all, pass } = pair();
    ends.owner.set({ items: [LIST[0], row("달걀 한 판", true), ...LIST.slice(2)] });
    ends.guest.set({ items: [...LIST, row("귤 한 봉지")] });
    await pass(0);
    ends.guest.set({ items: items(ends.guest).filter((item) => item.text !== "대파") });
    await pass(0);
    await all();
    expect(ends.owner.now).toEqual(ends.guest.now);
    expect(items(ends.owner)).toEqual([
      row("우유"),
      row("달걀 한 판", true),
      row("두부 두 모"),
      row("귤 한 봉지"),
    ]);
  });

  it("one that came but was not heard of is not done twice", async () => {
    const { ends, all, pass } = pair();
    ends.guest.set({ items: [...LIST, row("귤")] });
    await pass(0, "unheard");
    ends.guest.set({ items: [...LIST, row("귤"), row("배")] });
    await all();
    expect(
      items(ends.owner)
        .map((item) => item.text)
        .slice(-2),
    ).toEqual(["귤", "배"]);
    expect(ends.guest.now).toEqual(ends.owner.now);
  });

  it("a lost one goes with the next push", async () => {
    const { ends, all, pass, going } = pair();
    ends.owner.set({ items: LIST.slice(1) });
    await pass(0, "lost");
    expect(going).toHaveLength(0);
    void ends.owner.push();
    await all();
    expect(ends.guest.now).toEqual({ items: LIST.slice(1) });
  });

  it("what was not heard of before a restart is no removal after it", async () => {
    const { ends, all, pass, restart } = pair();
    ends.owner.set({ items: [...LIST, row("귤")] });
    await pass(0, "lost");
    await restart("owner");
    ends.guest.set({ items: [...LIST, row("김")] });
    await pass(1);
    await all();
    const texts = items(ends.owner).map((item) => item.text);
    expect(texts).toHaveLength(LIST.length + 2);
    expect(ends.guest.now).toEqual(ends.owner.now);
  });

  it("goes on from what it kept, when a desk starts again in between", async () => {
    const { ends, all, pass } = pair();
    ends.guest.set({ items: [...LIST, row("귤")] });
    const kept: Kept = JSON.parse(JSON.stringify(ends.guest.kept()));
    ends.guest.stop();
    await pass(0);
    const sent: Change[] = [];
    ends.guest = new Side(
      {
        owner: false,
        send: async (change) => {
          sent.push(change);
          ends.owner.take(change);
          return true;
        },
      },
      kept,
    );
    ends.owner.set({ items: items(ends.owner).slice(1) });
    ends.guest.set({ items: [...LIST, row("귤"), row("감")] });
    await all();
    expect(ends.guest.now).toEqual(ends.owner.now);
    expect(items(ends.owner).map((item) => item.text)).toEqual([
      "달걀 한 판",
      "대파",
      "두부 두 모",
      "귤",
      "감",
    ]);
  });
});

/** Numbers that look random and are the same each run. */
function numbers(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

it("whatever the two do and whenever it comes, both end with the same and no added item is lost", async () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const pick = numbers(seed);
    const { ends, going, pass, all, restart } = pair();
    const added = new Set<string>();
    const gone = new Set<string>();
    for (let step = 0; step < 25; step += 1) {
      const side = pick(2) ? ends.owner : ends.guest;
      const list = items(side).map((item) => ({ ...item }));
      const at = pick(Math.max(1, list.length));
      const act = pick(6);
      if (act === 0 && list[at]) {
        gone.add(list[at].text);
        list.splice(at, 1);
      } else if (act <= 2) {
        const text = `새 ${seed}-${step}`;
        added.add(text);
        list.splice(pick(list.length + 1), 0, row(text));
      } else if (act <= 4 && list[at]) list[at].done = !list[at].done;
      if (act <= 4) side.set({ items: list });
      // Messages of one end come in order: only the first of each is let through.
      if (going.length > 0 && pick(3) > 0) {
        const firsts = going.length > 1 && going[0]?.to !== going[1]?.to ? 2 : 1;
        await pass(pick(firsts), pick(8) === 0 ? "unheard" : "taken");
        void ends.owner.push();
        void ends.guest.push();
      }
      if (pick(12) === 0) await restart(pick(2) ? "owner" : "guest");
    }
    await all();
    const where = `seed ${seed}`;
    expect(same(ends.owner.now, ends.guest.now), where).toBe(true);
    const texts = items(ends.owner).map((item) => item.text);
    expect(new Set(texts).size, where).toBe(texts.length);
    for (const text of added) if (!gone.has(text)) expect(texts, where).toContain(text);
  }
});
