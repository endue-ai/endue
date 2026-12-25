/** What the brain gives the tool, read with care, and whom a name means. */
import type { BridgeEvent, Friend } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { Link, named, who } from "./link";
import { readMeet } from "./tool";

const friend = (handle: string, name: string) =>
  ({ id: `did:wba:endue.id:agents:${handle}`, handle, name }) as Friend;
const day = (d: number, month = 11, year = 2026) => new Date(year, month, d).getTime();

describe("the tool's arguments", () => {
  it("a dinner has its evening and its two hours", () => {
    const given = { friend: " 지민 ", what: "dinner", from: "2026-12-28", to: "2027-01-03" };
    expect(readMeet(given)).toEqual({
      friend: "지민",
      what: "dinner",
      from: day(28),
      to: day(3, 0, 2027),
      hours: { from: 18.5 * 60, to: 21 * 60 },
      minutes: 120,
    });
  });

  it("the hour said is the hour it starts, and a place is only a place", () => {
    const base = { friend: "Sam", what: "coffee", from: "2026-12-30" };
    expect(readMeet({ ...base, hours: { from: "15:30" } })).toMatchObject({
      to: day(30),
      hours: { from: 15.5 * 60, to: 16.5 * 60 },
    });
    expect(readMeet({ ...base, hours: { from: "10:00", to: "18:00" }, minutes: 30 })).toMatchObject(
      { hours: { from: 600, to: 1080 }, minutes: 30 },
    );
    expect(readMeet({ ...base, place: " **성수**\n <b>역</b> " }).place).toBe("성수 b역/b");
    expect(readMeet({ ...base, place: "길".repeat(90) }).place).toHaveLength(60);
    expect(readMeet({ ...base, place: "  " })).not.toHaveProperty("place");
    expect(readMeet({ ...base, minutes: 100_000 }).minutes).toBe(60);
  });

  it("what is wrong is said", () => {
    const base = { friend: "Sam", what: "coffee", from: "2026-12-30" };
    for (const [args, said] of [
      [undefined, /friend/u],
      [{ ...base, friend: "  " }, /friend/u],
      [{ ...base, what: "party" }, /dinner/u],
      [{ ...base, from: "next week" }, /from/u],
      [{ ...base, from: "2026-02-30" }, /from/u],
      [{ ...base, to: "2026-12-29" }, /before/u],
      [{ ...base, to: "2027-01-31" }, /14 days/u],
      [{ ...base, hours: { from: "evening" } }, /hours/u],
    ] as const)
      expect(() => readMeet(args)).toThrow(said);
  });
});

describe("whom a name means", () => {
  const friends = [
    friend("jimin", "김지민"),
    friend("jimin-p", "박지민"),
    friend("sam", "Sam Lee"),
    friend("hyuni", "현이"),
  ];
  const handles = (said: string) => named(friends, said).map((f) => f.handle);

  it("a handle or a whole name first, then a part, then a friend's ending", () => {
    expect(handles("@jimin")).toEqual(["jimin"]);
    expect(handles("김지민 님")).toEqual(["jimin"]);
    expect(handles("지민이")).toEqual(["jimin", "jimin-p"]);
    expect(handles("현이")).toEqual(["hyuni"]);
    expect(handles("sam")).toEqual(["sam"]);
    expect(handles("Sam lee")).toEqual(["sam"]);
  });

  it("both of one name, each with the handle once", () => {
    const same = [friend("mina", "민아 (@mina)"), friend("joon", "민아 (@joon)")];
    expect(named(same, "민아").map(who)).toEqual(["민아 (@mina)", "민아 (@joon)"]);
    expect(named(same, "민아 joon").map((f) => f.handle)).toEqual(["joon"]);
    expect(who(friend("sam", "Sam Lee"))).toBe("Sam Lee (@sam)");
    expect(who({ handle: "sam" })).toBe("@sam");
  });

  it("nobody by a letter, by nothing, or by another's name", () => {
    for (const said of ["", " ", "민", "이", "서윤", "서윤이", "님"])
      expect(handles(said)).toEqual([]);
  });
});

describe("a message and its answer", () => {
  function link() {
    let heard: (event: BridgeEvent) => void = () => {};
    const messages = vi.fn();
    const calls: unknown[] = [];
    const core = {
      call: vi.fn(async (method: string, params: unknown) => {
        calls.push([method, params]);
        if (method === "friends.reply") throw new Error("not_found");
        return { task: "t-1" };
      }),
      onEvent: (listener: (event: BridgeEvent) => void) => {
        heard = listener;
        return () => {};
      },
    };
    const answered = (data: object) =>
      heard({ event: "friends.answered", data: { task: "t-1", ...data } } as BridgeEvent);
    return { link: new Link(core as never, messages), answered, messages, calls };
  }
  const said = { kind: "meet.said", meet: "m", yes: true } as const;

  it("an answer that is there before the message's number is not lost", async () => {
    const l = link();
    l.answered({ waiting: true });
    l.answered({ message: said });
    const waiting = vi.fn();
    const { came } = await l.link.ask("did", { kind: "ok" }, { waiting });
    expect(await came).toEqual({ message: said });
    expect(waiting).toHaveBeenCalledOnce();
  });

  it("one with nothing in it is a problem, and a second answer changes nothing", async () => {
    const l = link();
    const { came } = await l.link.ask("did", { kind: "ok" });
    l.answered({});
    l.answered({ message: said });
    expect(await came).toEqual({ problem: "unknown" });
  });

  it("a reply whose way is closed says so", async () => {
    const l = link();
    expect(await l.link.reply("rt-1", "no")).toBe(false);
    expect(l.calls.at(-1)).toEqual(["friends.reply", { task: "rt-1" }]);
  });
});
