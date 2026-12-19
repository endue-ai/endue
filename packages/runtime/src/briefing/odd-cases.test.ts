// The briefing past its tidy case (docs/qa/TESTING.md, "Odd cases"): more runs than a page, runs
// that were one command an agent called, the same name twice, many things at once, a busy inbox,
// Korean on the card, and a card whose long lines stay inside it.
import { readFileSync } from "node:fs";
import type { MessageItem, RunItem } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { emptyState, Store } from "../shell/state";
import { assemble } from "./assemble";
import { gather } from "./gather";
import type { Facts } from "./types";

const at = (hour: number, minute = 0, day = 19) => new Date(2026, 11, day, hour, minute).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const all = () => true;

const evening = (over: Partial<Facts> = {}): Facts => ({
  kind: "evening",
  now: at(18, 30),
  lang: "ko",
  greeting: "",
  events: [],
  mail: [],
  ended: [],
  waiting: [],
  tonight: [],
  running: [],
  ...over,
});

const rowOf = (facts: Facts, part: string) => {
  const row = assemble(facts, all).rows.find((r) => r.part === part);
  if (!row) throw new Error(`no ${part} row`);
  return row;
};

describe("the card's words in the odd cases", () => {
  it("names a run that runs twice once, and counts it on its entry", () => {
    const row = rowOf(evening({ running: ["Codex · api", "Codex · api"] }), "tonight");
    expect(row.line).toBe("‘Codex · api’ 작업이 오늘 밤에도 계속 돌아가요.");
    expect(row.line).not.toContain("및");
    expect(row.entries).toEqual(["Codex · api ×2 · 진행 중"]);
  });

  it("names two of many, and says how many more", () => {
    const running = ["A", "B", "C", "D", "E"];
    expect(rowOf(evening({ running }), "tonight").line).toBe(
      "‘A’, ‘B’ 외 3개 작업이 오늘 밤에도 계속 돌아가요.",
    );
    // Repeats count toward what the two names stand for, not toward "more".
    expect(rowOf(evening({ running: ["A", "A", "B", "C"] }), "tonight").line).toBe(
      "‘A’, ‘B’ 외 1개 작업이 오늘 밤에도 계속 돌아가요.",
    );
    expect(rowOf(evening({ running: ["A", "B"] }), "tonight").line).toBe(
      "‘A’ 및 ‘B’ 작업이 오늘 밤에도 계속 돌아가요.",
    );
    const en = rowOf(evening({ lang: "en", running: ["A", "B", "C"] }), "tonight").line;
    expect(en).toBe("Still running tonight: ‘A’, ‘B’ and 1 more.");
  });

  it("names two of many in every language, with its own list mark", () => {
    const marks = { en: ", ", ko: ", ", ja: "、", zh: "、", fr: ", ", de: ", " } as const;
    for (const [lang, mark] of Object.entries(marks)) {
      const facts = evening({ lang: lang as Facts["lang"], running: ["A", "B", "C", "D"] });
      const line = rowOf(facts, "tonight").line;
      expect(line, lang).toContain(`‘A’${mark}‘B’`);
      expect(line, lang).toContain("2");
      for (const left of ["\u0001", "\u0002", "\u0003", "{", "}"]) {
        expect(line, lang).not.toContain(left);
      }
    }
  });

  it("says how many routines run tonight past the two it names", () => {
    const tonight = [1, 2, 3, 4].map((n) => ({ name: `R${n}`, at: at(20 + n) }));
    const line = rowOf(evening({ tonight }), "tonight").line;
    expect(line).toMatch(/^오늘 밤에는 ‘R1’ \(.+\), ‘R2’ \(.+\) 외 2개 루틴이 돌아요\.$/);
  });

  it("folds the same ended run into one entry with its count, by name and state", () => {
    const ended = [
      { name: "Fix the dock", state: "done" as const, at: at(17) },
      { name: "Fix the dock", state: "done" as const, at: at(16) },
      { name: "Fix the dock", state: "failed" as const, at: at(15) },
      { name: "Fix the dock", state: "done" as const, at: at(14) },
    ];
    expect(rowOf(evening({ ended }), "overnight").entries).toEqual([
      "Fix the dock ×3 · 끝남",
      "Fix the dock · 실패",
    ]);
  });

  it("says 'more than' when more runs ended than were read, never the page's size as the count", () => {
    const ended = Array.from({ length: 1000 }, (_, i) => ({
      name: `run ${i}`,
      state: "done" as const,
      at: at(17) - i,
    }));
    const line = rowOf(evening({ ended, endedMore: true }), "overnight").line;
    expect(line).toBe("오늘 작업이 1000개 넘게 끝났어요.");
    expect(rowOf(evening({ ended }), "overnight").line).toBe("오늘 작업 1000개가 끝났어요.");
  });

  it("keeps nothing a harness wrote or an English fallback on a Korean card it was given clean", () => {
    const b = assemble(
      evening({ ended: [{ name: "작업 지도 고치기", state: "done", at: at(17) }] }),
      all,
    );
    for (const row of b.rows) expect(`${row.line} ${row.entries.join(" ")}`).not.toMatch(/session/);
  });
});

/** A desk index that pages as the core does: `limit` items a page, then a cursor to the rest. */
function index(items: { run?: RunItem[]; message?: MessageItem[] }) {
  const queries: { kind: string; query: Record<string, unknown> }[] = [];
  const matches = (
    item: Record<string, unknown>,
    w: { field: string; op: string; value?: unknown },
  ) => {
    const v = item[w.field];
    switch (w.op) {
      case "eq":
        return v === w.value;
      case "gt":
        return typeof v === "string" && v > String(w.value);
      case "gte":
        return typeof v === "string" && v >= String(w.value);
      case "lt":
        return typeof v === "string" && v < String(w.value);
      case "exists":
        return (v !== undefined) === (w.value ?? true);
      default:
        throw new Error(`op ${w.op}`);
    }
  };
  const call = async (method: string, params: unknown) => {
    if (method === "perm.request") return { granted: true };
    if (method === "routines.list") return { routines: [], held: [] };
    if (method === "routines.runs") return { runs: [] };
    if (method !== "data.query") throw new Error(`${method} is not here`);
    const query = (params as { query: Record<string, unknown> }).query;
    const kind = (query.kinds as string[])[0] ?? "";
    queries.push({ kind, query });
    const where = (query.where ?? []) as { field: string; op: string; value?: unknown }[];
    const found = ((items as Record<string, Record<string, unknown>[]>)[kind] ?? []).filter(
      (item) => where.every((w) => matches(item, w)),
    );
    const start = Number(query.cursor ?? 0);
    const limit = Number(query.limit ?? 50);
    expect(limit).toBeLessThanOrEqual(500);
    const end = start + limit;
    return {
      items: found.slice(start, end),
      ...(end < found.length ? { cursor: String(end) } : {}),
    };
  };
  return { core: { call } as never, queries };
}

const ctxOf = () => {
  const store = new Store(emptyState("ko"));
  const settings = {
    get: (_key: string, fallback?: unknown) => fallback,
    onChange: () => () => {},
  };
  return { store, runtime: { settings } } as never;
};

const run = (i: number, over: Partial<RunItem> = {}): RunItem => ({
  id: `r-${i}`,
  source: { connector: "desk.agents.observed", instance: "default" },
  kind: "run",
  title: `Run ${i}`,
  updatedAt: iso(at(17)),
  agent: "codex",
  state: "done",
  startedAt: iso(at(9)),
  endedAt: iso(at(17) - i * 1000),
  ...over,
});

const facts = (core: never, now = at(18, 30)) =>
  gather(ctxOf(), core, "evening", {
    now,
    given: {},
    greeting: "",
    weather: async () => undefined,
    wait: 1000,
  });

describe("what the briefing reads in the odd cases", () => {
  it("counts work only: one command an agent called is not a run that ended", async () => {
    const commands = Array.from({ length: 300 }, (_, i) =>
      run(1000 + i, { title: "컴퓨터: 창과 디스플레이 목록", command: "computer.windows" }),
    );
    const { core, queries } = index({ run: [...commands, run(1), run(2)] });
    const f = await facts(core);
    expect(f.ended.map((e) => e.name)).toEqual(["Run 1", "Run 2"]);
    expect(f.endedMore).toBeUndefined();
    const runs = queries.filter((q) => q.kind === "run");
    expect(runs.length).toBeGreaterThan(0);
    for (const q of runs)
      expect(q.query.where).toContainEqual({ field: "command", op: "exists", value: false });
  });

  it("reads past one page, and says there were more past its most", async () => {
    const exactly = (n: number) => index({ run: Array.from({ length: n }, (_, i) => run(i)) });
    for (const [n, length, more] of [
      [500, 500, false],
      [501, 501, false],
      [1000, 1000, false],
      [1001, 1000, true],
      [1700, 1000, true],
    ] as const) {
      const f = await facts(exactly(n).core);
      expect([n, f.ended.length, f.endedMore === true]).toEqual([n, length, more]);
    }
  });

  it("finds important mail behind a page of ordinary mail", async () => {
    const newsletter = (i: number): MessageItem => ({
      id: `m-${i}`,
      source: { connector: "acme.imap", instance: "work" },
      kind: "message",
      title: `Newsletter ${i}`,
      updatedAt: iso(at(17)),
      from: { name: "News", email: "news@example.com" },
      receivedAt: iso(at(17) - i * 1000),
      unread: true,
    });
    const plain = Array.from({ length: 700 }, (_, i) => newsletter(i));
    const flagged: MessageItem = {
      ...newsletter(0),
      id: "m-flagged",
      title: "Contract draft",
      from: { name: "Mina Park", email: "mina@example.com" },
      receivedAt: iso(at(9)),
      raw: { flagged: true },
    };
    const { core } = index({ message: [...plain, flagged] });
    const f = await facts(core);
    expect(f.mail.map((m) => m.id)).toEqual(["m-flagged"]);
  });

  it("names what still runs tonight without one command an agent called", async () => {
    const { core } = index({
      run: [
        run(1, { state: "running", title: "Codex · api", endedAt: undefined }),
        run(2, { state: "running", title: "Codex · api", endedAt: undefined }),
        run(3, { state: "running", title: "컴퓨터: 창 목록", command: "x", endedAt: undefined }),
      ],
    });
    const f = await facts(core);
    expect(f.running).toEqual(["Codex · api", "Codex · api"]);
    expect(rowOf(f, "tonight").line).toBe("‘Codex · api’ 작업이 오늘 밤에도 계속 돌아가요.");
  });
});

describe("the card's layout in the odd cases", () => {
  const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("keeps a long entry inside the card: the row's one column is no wider than the card", () => {
    const row = /\.eris-briefing-row \{([^}]*)\}/.exec(css("./briefing.css"))?.[1] ?? "";
    expect(row).toContain("grid-template-columns: minmax(0, 1fr)");
    const entry = /\.eris-briefing-entry \{([^}]*)\}/.exec(css("./briefing.css"))?.[1] ?? "";
    expect(entry).toContain("text-overflow: ellipsis");
    expect(entry).toContain("white-space: nowrap");
  });

  it("breaks Korean between words on the desk and on every app page, and only Korean", () => {
    for (const sheet of ["../desk.css", "../../../ui/src/base.css"]) {
      const rule = /html:lang\(ko\) \{([^}]*)\}/.exec(css(sheet))?.[1] ?? "";
      expect(rule, sheet).toContain("word-break: keep-all");
      expect(rule, sheet).toContain("overflow-wrap: break-word");
      expect(css(sheet), sheet).not.toMatch(/:lang\((ja|zh)\)[^{]*\{[^}]*keep-all/);
    }
  });
});
