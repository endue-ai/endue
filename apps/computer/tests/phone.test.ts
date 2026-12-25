// The person's iPhone through iPhone Mirroring (ADR 0954): the app opened, the steps taken by their
// words at the pace of the screen, the way kept, what is only the person's handed to them, and their
// own app in front again.
import { describe, expect, it } from "vitest";
import { phoneTools } from "../ui/phone.js";
import { find, icon, plain } from "../ui/phone-screen.js";
import { createViews } from "../ui/views.js";
import { DELIVERY, fakePhone, type Loose, MIRROR, type Screen } from "./phone-fake";

const ERIS = { invocationId: "i1", caller: "agent:eris", turn: "t1" };
const STEPS = [{ tap: "주문내역" }, { tap: "같은 메뉴 담기" }, { tap: "장바구니 보기" }];

function tool(
  screens: Record<string, Screen> = DELIVERY,
  options: Parameters<typeof fakePhone>[1] = {},
) {
  const phone = fakePhone(screens, options);
  const view = createViews(async () => ({ x: 0, y: 0, width: 1440, height: 900 }));
  const desk = { see: phone.see, tell: () => phone.see, view, narrow: () => false };
  const on = { ...desk, named: async () => undefined, running: phone.running, now: phone.now };
  const { phone: run } = phoneTools(phone.act, on as never, phone.around);
  const taps = () => phone.acts.filter((a) => a.method === "computer.input.click");
  return {
    phone,
    taps,
    run: (args: object, by: Loose = ERIS): Promise<Loose> => run(args, by ?? undefined),
  };
}

describe("the phone", () => {
  it("is opened, its app pressed by its icon, and the steps taken in one call", async () => {
    const { phone, run, taps } = tool();
    const first = await run({ app: "배달한끼" });
    expect(phone.acts[0]).toMatchObject({
      method: "computer.apps.launch",
      params: { bundleId: MIRROR },
      hers: true,
    });
    // The icon stands over its name.
    expect(taps()[0]?.params).toEqual({ x: 960, y: 235 - 9 - 35, count: 1 });
    expect(first).toMatchObject({ app: { bundleId: MIRROR }, screen: { window: 5 } });
    expect(first.lines.map((l: Loose) => l.text)).toContain("주문내역");
    expect(phone.told).toEqual([
      ["desk.eris.progress", { step: "phone.opening" }],
      ["desk.eris.progress", { step: "phone.finding 배달한끼" }],
    ]);

    const from = phone.clock();
    const done = await run({ steps: STEPS, for: "지난번 김치찌개 다시 담기", order: "김치찌개" });
    expect(done).toMatchObject({ taken: 3 });
    expect(done.lines.map((l: Loose) => l.text)).toContain("합계 21,000원");
    // Each press waits only for its words to stand still: under the mockup's 1.7 s, light aside.
    const gaps = taps()
      .slice(1)
      .map((tap, i, all) => tap.at - (all[i - 1]?.at ?? from));
    expect(Math.max(...gaps)).toBeLessThan(1000);
    // The order is followed, and the person's own app is in front again: no act of hers.
    expect(phone.told.at(-1)).toEqual(["desk.eris.phone-order", { about: "김치찌개" }]);
    expect(phone.front()).toBe(530);
    expect(phone.acts.at(-1)).toMatchObject({ method: "computer.apps.activate", hers: false });
  });

  it("keeps a way that worked and tells of it the next time", async () => {
    const { phone, run } = tool();
    await run({ app: "배달한끼" });
    await run({ steps: STEPS.slice(0, 1) });
    await run({ steps: STEPS.slice(1), for: "김치찌개 다시" });
    expect(phone.kept["phone-ways"]).toEqual([
      { app: "배달한끼", for: "김치찌개 다시", steps: STEPS },
    ]);
    phone.show("home");
    const again = await run({ app: "배달한끼" }, { ...ERIS, turn: "t2" });
    expect(again.known).toEqual([{ for: "김치찌개 다시", steps: STEPS }]);
    // The same task again takes its place; what was typed is never kept.
    await run({ steps: STEPS, for: "김치찌개 다시" }, { ...ERIS, turn: "t2" });
    expect(phone.kept["phone-ways"]).toHaveLength(1);
    phone.show("home");
    await run({ app: "배달한끼" }, { ...ERIS, turn: "t3" });
    await run({ steps: [{ type: "김치" }], for: "찾기" }, { ...ERIS, turn: "t3" });
    expect(phone.kept["phone-ways"]).toHaveLength(1);
  });

  it("hands the person what is only theirs, and stops there", async () => {
    const { phone, run } = tool(DELIVERY, { at: "cart", running: true });
    const left = await run({ steps: [{ tap: "결제하기" }, { tap: "홈" }] });
    expect(left).toMatchObject({ taken: 0, person: expect.stringContaining("the person's") });
    expect(left.lines.map((l: Loose) => l.text)).toContain("합계 21,000원");
    expect(phone.front()).toBe(530);
  });

  it("goes through Spotlight where the Home Screen does not show the app", async () => {
    const { phone, run } = tool({
      ...DELIVERY,
      home: { shows: [["지도", 960, 235]], on: { "cmd+3": "search" } },
    });
    const opened = await run({ app: "배달한끼" });
    const keys = phone.acts.filter((a) => /keys|type/.test(a.method)).map((a) => a.params);
    expect(keys).toEqual([
      { keys: ["cmd+3"] },
      { text: "배달한끼", paste: true },
      { keys: ["return"] },
    ]);
    expect(opened.lines.map((l: Loose) => l.text)).toContain("오늘은 뭐 먹지?");
    const none = tool({
      home: { shows: [["지도", 960, 235]], on: { "cmd+3": "search" } },
      search: { shows: [["검색 결과 없음", 1060, 300]] },
    });
    await expect(none.run({ app: "배달한끼" })).rejects.toThrow(
      /no app called 배달한끼.*결과 없음/,
    );
  });

  it("scrolls on for words further down, and says which it did not find", async () => {
    const list = {
      home: { shows: [["하나", 1060, 200]], on: { down: "more" } },
      more: { shows: [["둘", 1060, 200]], on: { down: "last" } },
      last: { shows: [["셋", 1060, 500]], to: { 셋: "open" } },
      open: { shows: [["열림", 1060, 200]] },
    } satisfies Record<string, Screen>;
    const { phone, run } = tool(list, { running: true });
    expect(await run({ steps: [{ tap: "셋" }] })).toMatchObject({ taken: 1 });
    expect(phone.at()).toBe("open");
    const other = tool(list, { running: true });
    const missing = await other.run({ steps: [{ tap: "넷" }, { tap: "셋" }], for: "넷 열기" });
    expect(missing).toMatchObject({ taken: 0, missing: "넷" });
    // Nothing is over: no way is kept, and the phone stays in front for her next step.
    expect(other.phone.kept).toEqual({});
    expect(other.phone.front()).toBe(77);
  });

  it("waits for a phone that is on its way, and for a screen that slides in", async () => {
    const { phone, run } = tool(
      { ...DELIVERY, coming: { shows: [["iPhone에 연결 중…", 1060, 400]] } },
      { at: "coming", slow: 3 },
    );
    const opening = run({ app: "배달한끼" });
    phone.show("home");
    expect((await opening).lines.map((l: Loose) => l.text)).toContain("주문내역");
  });

  it("takes places on the picture, the phone's own keys and the person's palette", async () => {
    const { phone, run, taps } = tool(DELIVERY, { running: true });
    await run({}, null);
    expect(phone.told).toEqual([]);
    await run({ steps: [{ x: 500, y: 500 }, { press: "home" }, { scroll: "up" }] }, null);
    expect(taps()[0]?.params).toEqual({ x: 1060, y: 450, count: 1 });
    expect(phone.acts.map((a) => a.params)).toContainEqual({ keys: ["cmd+1"] });
    expect(phone.acts.at(-1)?.params).toMatchObject({ at: { x: 1060, y: 450 }, dy: -12 });
  });
});

describe("words on its screen", () => {
  const line = (text: string, x = 0, y = 0, width = 100) => ({
    text,
    frame: { x, y, width, height: 20 },
  });

  it("are found however they were spaced or misread", () => {
    const lines = [line("장바구니에 담긴 메뉴를 확인하세요"), line("장바구니  보기"), line("담기")];
    expect(find(lines, "장바구니 보기")?.line).toBe(lines[1]);
    expect(find(lines, "장바구나 보기")?.line).toBe(lines[1]);
    // A short name is not misread into another one.
    expect(find([line("홈")], "흠")).toBeUndefined();
    expect(find(lines, "없는 말")).toBeUndefined();
    expect(find(lines, " … ")).toBeUndefined();
    expect(find([], "담기")).toBeUndefined();
    expect(plain("  Order Again! ")).toBe("orderagain");
  });

  it("are pressed at their own part of a joined line, and by number when several say it", () => {
    const joined = line("취소 확인", 100, 40, 200);
    expect(find([joined], "취소")?.at.x).toBeLessThan(170);
    expect(find([joined], "확인")?.at.x).toBeGreaterThan(230);
    const twice = [line("담기", 0, 10), line("담기", 0, 90)];
    expect(find(twice, "담기", 2)?.at.y).toBe(100);
    expect(find(twice, "담기", 3)).toBeUndefined();
  });

  it("are an icon's name only in a row of names", () => {
    const row = [line("지도", 0, 100, 40), line("배달", 100, 101, 40), line("사진", 200, 99, 40)];
    expect(icon(row, "배달")).toEqual({ x: 120, y: 66 });
    expect(icon([line("배달", 100, 100, 40)], "배달")).toBeUndefined();
  });
});
