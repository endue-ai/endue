// @vitest-environment jsdom
/**
 * A whole call, from the first promise to the last word (ADR 0951), over a fake core, brain and
 * apps, with her real island, questions and subtitles: a quote and a meeting promised in the call
 * are ready when it ends, her question shows both, and one yes sends them after three seconds, or
 * nothing at all after "잠깐".
 */
import type { BridgeEvent } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { ManualClock } from "../clock";
import { answerAsk, mountAsks } from "../eris/ask-mount";
import type { HudView } from "../eris/hud";
import { mountHud } from "../eris/hud-mount";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { mountSubtitles, SUBTITLES } from "../subtitles/mount";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";

/** Thursday 24 December 2026, 14:24, on the clock of whoever runs this. */
const NOW = new Date(2026, 11, 24, 14, 24).getTime();
const EVENT = {
  id: "e1",
  source: { connector: "desk.calendar", instance: "local" },
  kind: "event",
  title: "Northwind 주간 통화",
  start: new Date(NOW - 24 * 60_000).toISOString(),
  end: new Date(NOW + 6 * 60_000).toISOString(),
  allDay: false,
  attendees: [
    { name: "Sarah Kim", email: "sarah@northwind.example" },
    { name: "Dev", email: "dev@northwind.example" },
  ],
  raw: { calendarId: "work" },
};
const DRAFT = {
  title: "견적서",
  columns: ["항목", "수량", "단가", "금액"],
  rows: [
    ["기본 요금제", "40석", "35,000", "1,400,000"],
    ["12개월", "12", "1,400,000", "16,800,000"],
    ["연간 할인", "10%", "", "−1,680,000"],
    ["합계", "", "", "15,120,000"],
  ],
  missing: [],
  label: "견적서 40석 · 12개월",
  noun: "견적서",
  value: "15,120,000원",
  subject: "Quote for 40 seats",
  body: "Hi Sarah,\n\nThe quote is attached.",
};

describe("what is promised in a call", () => {
  let clock: ManualClock;
  let store: Store;
  let settings: Map<string, unknown>;
  let ran: [string, Record<string, unknown>][];
  let written: Map<string, string>;
  let views: (HudView | null)[];
  let emit: (event: BridgeEvent) => void;
  let ends: (() => void)[];
  let room: Attention;
  let draft: unknown;
  let refuse: Set<string>;

  const say = (line: number, text: string, mine: boolean) =>
    emit({
      event: "audio.heard",
      data: { captureId: mine ? "c-2" : "c-1", text, final: true, line },
    });
  const flush = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 50) {
      clock.advance(Math.min(50, left));
      await flush();
    }
  };
  const runs = (id: string) => ran.filter(([command]) => command === id).map(([, args]) => args);
  const answer = async (line: string) => {
    void answerAsk({ store }, line);
    await flush();
    await pass(50);
  };
  const view = () => views.at(-1) ?? undefined;

  beforeEach(async () => {
    clock = new ManualClock();
    settings = new Map<string, unknown>([
      ["desk.eris.subtitles.allowed", true],
      ["desk.eris.subtitles.promises-allowed", true],
    ]);
    ran = [];
    written = new Map();
    views = [];
    ends = [];
    draft = DRAFT;
    refuse = new Set();
    room = new Attention();
    room.take({ ...OPEN, active: ["meeting"], since: "" });
    store = new Store({ ...sampleState("ko", 0), agents: [], localAgents: [] });
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    const listeners = new Set<(event: BridgeEvent) => void>();
    emit = (event) => {
      for (const listener of [...listeners]) listener(event);
    };
    const brain = (prompt: string, tool: string) => {
      if (tool === "promise_draft") return draft;
      if (tool === "meeting_summary") return { summary: "요약", decisions: [], todos: [] };
      const lines = [...prompt.matchAll(/^(\d+): (.*)$/gmu)].map((m) => {
        const text = m[2] ?? "";
        const promise = /send it today/u.test(text)
          ? { kind: "sheet", what: "40석 견적서", by: "오늘까지" }
          : /Tuesday works/u.test(text)
            ? { kind: "meeting", what: "Northwind 시범 도입 2차", start: "2026-12-29T10:00" }
            : undefined;
        return { n: Number(m[1]), text: `번역 ${m[1]}`, ...(promise ? { promise } : {}) };
      });
      return { lines };
    };
    let captures = 0;
    let turns = 0;
    const core = {
      call: async (method: string, params: Record<string, unknown>) => {
        if (method === "audio.capture.start") {
          captures += 1;
          const app = {
            pid: 7,
            name: "화상회의",
            over: { x: 44, y: 236, width: 620, height: 410 },
          };
          return { captureId: `c-${captures}`, ...(params.app ? { app } : {}) };
        }
        if (method === "brain.ask") {
          const turnId = `t-${++turns}`;
          const { name } = params.tool as { name: string };
          const structured = brain(String(params.prompt), name);
          queueMicrotask(() =>
            emit({ event: "brain.turn", data: { turnId, kind: "completed", structured } } as never),
          );
          return { turnId };
        }
        if (method === "perm.request") return { granted: true };
        if (method === "data.query") return { items: [EVENT] };
        if (method === "fs.write") written.set(String(params.path), String(params.content));
        if (method.startsWith("search.")) return { hits: [] };
        return { approvals: [], routines: [], held: [] };
      },
      onEvent: (listener: (event: BridgeEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const defined = new Map<string, { run(args?: unknown): unknown }>();
    const commands = {
      list: () => [],
      has: (id: string) => id !== "desk.contacts.find",
      define: (id: string, spec: { run(args?: unknown): unknown }) => {
        defined.set(id, spec);
        return () => {};
      },
      run: async (id: string, args: Record<string, unknown> = {}) => {
        ran.push([id, args]);
        if (refuse.has(id)) throw new Error(`${id} refused`);
        if (id === "desk.windows.list") return { screen: { w: 1280, h: 800 }, windows: [] };
        return defined.get(id)?.run(args);
      },
    };
    const ctx = {
      store,
      wm,
      attention: room,
      runtime: {
        commands,
        settings: {
          get: (key: string, fallback?: unknown) =>
            settings.has(key) ? settings.get(key) : fallback,
          set: (key: string, value: unknown) => settings.set(key, value),
          onChange: () => () => {},
        },
        notify: () => {},
        shortcuts: { focused: null },
      },
      bridge: {
        user: { info: async () => ({ name: "Mina Park" }) },
        storage: { get: async () => undefined, set: async () => {} },
        hud: { show: (v: HudView | null) => views.push(v), acts: () => () => {} },
      },
      eris: { say: () => {}, setState: () => {} },
      ticker: Object.assign(clock, { animate: () => Promise.resolve() }),
      reduced: () => false,
      wall: () => NOW + clock.now(),
      keyOf: () => undefined,
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    const { dispose } = mountHud(ctx, () => {});
    ends.push(mountAsks(ctx, core as never, { speak: () => null }));
    ends.push(mountSubtitles(ctx, core as never), dispose);
    defined.get(SUBTITLES)?.run({ from: "en" });
    await flush();
  });

  afterEach(() => {
    for (const end of ends) end();
  });

  const call = async () => {
    say(0, "Could you send us a quote for forty seats by Monday?", false);
    await flush();
    say(0, "Sure, I'll send it today.", true);
    await flush();
    await pass(4000);
    say(1, "Could we meet again Tuesday at ten?", false);
    await flush();
    say(1, "Tuesday works.", true);
    await flush();
    await pass(500);
  };

  it("begins the quote at once, beside the call, and fills it in cell by cell", async () => {
    say(0, "Could you send us a quote for forty seats by Monday?", false);
    await flush();
    say(0, "Sure, I'll send it today.", true);
    await flush();
    expect(view()?.work).toEqual([
      { who: "약속 1", what: "40석 견적서 · 오늘까지", now: "뒤에서 초안 쓰는 중" },
    ]);
    const [path] = [...written.keys()];
    expect(path).toMatch(/^~\/\.desk\/drafts\/2026-12-24-142400\/40석 견적서\.csv$/u);
    expect(written.get(path ?? "")).toMatch(/^\uFEFF항목,수량,단가,금액\r\n,,,\r\n/u);
    expect(runs("desk.files.open")).toEqual([{ path, app: "endue.sheets" }]);
    await pass(4000);
    const cells = runs("endue.sheets.edit");
    expect(cells).toHaveLength(13);
    expect(cells[0]).toEqual({ path, range: "A2", values: [["기본 요금제"]] });
    expect(cells.at(-1)).toEqual({ path, range: "D5", values: [["15,120,000"]] });
    expect(view()?.work?.[0]?.now).toBe("초안 완성 · 보내기 전 확인 필요");
    expect(written.get(path ?? "")).toContain('"15,120,000"');
  });

  it("asks once at the end about both, and one yes sends them after three seconds", async () => {
    await call();
    expect(view()?.work?.map((w) => w.now)).toEqual([
      "초안 완성 · 보내기 전 확인 필요",
      "초대장 준비됨",
    ]);
    room.take({ ...OPEN, active: [], since: "" });
    await flush();
    await pass(600);
    expect(view()).toMatchObject({
      ring: "asking",
      state: "회의가 끝났어요",
      answers: { yes: "둘 다 보내기", no: "먼저 볼게요" },
      facts: [
        { label: "견적서 40석 · 12개월", value: "15,120,000원" },
        { label: "회의 초대 · 12월 29일 (화) 10:00", value: "Sarah Kim 외 1명" },
      ],
    });
    expect(runs("desk.apple-mail.send")).toEqual([]);
    await answer("둘 다 보내");
    expect(view()).toMatchObject({ state: "보내는 중", countdown: { length: 3000 } });
    await pass(2900);
    expect(runs("desk.apple-mail.send")).toEqual([]);
    await pass(200);
    const mails = runs("desk.apple-mail.send");
    expect(mails).toHaveLength(2);
    expect(mails[0]).toMatchObject({
      to: ["sarah@northwind.example", "dev@northwind.example"],
      subject: "Quote for 40 seats",
      attachments: [expect.stringMatching(/40석 견적서\.csv$/u)],
    });
    // The invitation's mail is in the language the others speak.
    expect(mails[1]?.subject).toMatch(/Tue, December 29/u);
    expect(runs("desk.calendar.save")).toEqual([
      {
        calendar: "work",
        changes: [expect.objectContaining({ do: "add", title: "Northwind 시범 도입 2차" })],
      },
    ]);
    expect(view()?.line).toBe("견적서와 회의 초대를 보냈어요. 회의 요약은 메모에 있어요.");
  });

  it("sends nothing after 잠깐, nor on a no", async () => {
    await call();
    room.take({ ...OPEN, active: [], since: "" });
    await flush();
    await pass(600);
    await answer("응");
    await pass(1000);
    expect(view()?.countdown).toBeDefined();
    await answer("잠깐");
    expect(view()?.countdown).toBeUndefined();
    await pass(10_000);
    expect(runs("desk.apple-mail.send")).toEqual([]);
    await answer("보내지 마");
    await pass(10_000);
    expect(runs("desk.apple-mail.send")).toEqual([]);
  });

  it("says what did not go, and what did", async () => {
    await call();
    refuse.add("desk.apple-mail.send");
    room.take({ ...OPEN, active: [], since: "" });
    await flush();
    await answer("둘 다 보내");
    await pass(3200);
    expect(view()).toMatchObject({
      ring: "problem",
      line: "견적서와 회의 초대를 보내지 못했어요. 초안은 그대로 있어요.",
    });
    expect(runs("desk.calendar.save")).toEqual([]);
  });

  it("takes a draft nobody could write to the to-dos, and asks about nothing to send", async () => {
    draft = { title: "견적서", label: "", noun: "", subject: "", body: "" };
    say(0, "Sure, I'll send it today.", true);
    await flush();
    await pass(300);
    expect(view()?.work?.[0]?.now).toBe("초안을 쓰지 못했어요");
    room.take({ ...OPEN, active: [], since: "" });
    await flush();
    await pass(600);
    expect(view()?.answers?.yes).not.toBe("보내기");
    expect(view()?.line).toContain("할 일을 미리 알림에 넣을까요");
  });
});
