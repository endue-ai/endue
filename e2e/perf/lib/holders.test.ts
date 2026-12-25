import { describe, expect, it } from "vitest";
import {
  checkTotal,
  dumpsOf,
  holders,
  markdown,
  type Page,
  pidsOf,
  surfacesOf,
  type TraceEvent,
} from "./holders";
import { kinds, parsePs, rssMb, treeOf } from "./memory";

const MB = 2 ** 20;

// A desk: its page in 905, with the own page of Mail's window; Mail in 906, with a worker; the
// launcher, an overlay not shown, in 907; 908 shows nothing; a terminal's shell.
const PROCS = treeOf(
  parsePs(`
  902   900 348160 /A/endue.app/Contents/MacOS/endue-desk
  903   902 143360 /A/Helpers/endue-desk Helper (GPU).app/x --type=gpu-process --lang=en
  904   902  79872 /A/Helpers/endue-desk Helper.app/x --type=utility --utility-sub-type=network.mojom.NetworkService
  905   902 337920 /A/Helpers/endue-desk Helper (Renderer).app/x --type=renderer --renderer-client-id=5
  906   902 122880 /A/Helpers/endue-desk Helper (Renderer).app/x --type=renderer --renderer-client-id=7
  907   902 133120 /A/Helpers/endue-desk Helper (Renderer).app/x --type=renderer --renderer-client-id=8
  908   902  92160 /A/Helpers/endue-desk Helper (Renderer).app/x --type=renderer --renderer-client-id=9
  909   902   2048 /bin/zsh -l
`),
  902,
);

const MAIL = "desk-app-surface://main.endue-mail/endue.mail/ui/index.html?v=3";
const desk = { pid: 905, isolate: "a", scriptBytes: 60 * MB, blinkBytes: 20 * MB, nodes: 5200 };
const mail = { pid: 906, isolate: "b", scriptBytes: 12 * MB, blinkBytes: 4 * MB, nodes: 300 };
const PAGES: Page[] = [
  { id: "D", type: "page", url: "desk-app://app/index.html", title: "endue", ...desk },
  { id: "W", type: "page", url: "about:blank", title: "desk-window:endue.mail", ...desk },
  { id: "M", type: "page", url: MAIL, title: "Mail", ...mail },
  {
    id: "K",
    parentId: "M",
    type: "worker",
    url: "desk-app-surface://main.endue-mail/endue.mail/ui/sync.js",
    title: "",
    pid: 906,
    isolate: "c",
    scriptBytes: 3 * MB,
    blinkBytes: MB,
  },
  {
    id: "L",
    type: "page",
    url: "desk-app-surface://main.endue-launcher/endue.launcher/ui/index.html?v=1",
    title: "Apps",
    pid: 907,
    isolate: "d",
    scriptBytes: 5 * MB,
    blinkBytes: 2 * MB,
    nodes: 90,
  },
];

const held = (footprintMb: number, holds = {}) => ({ footprintMb, holds });
const DUMPS = new Map([
  [902, held(300)],
  [903, held(260)],
  [904, held(40)],
  [905, held(180, { v8: 80, malloc: 40, blink_gc: 20, cc: 8 })],
  [906, held(45)],
  [907, held(35)],
  [908, held(20)],
]);
const SURFACES = [
  { id: "endue.mail", placement: "window", seen: 40 },
  { id: "endue.launcher", placement: "overlay", seen: 0 },
];
const ROWS = holders(PROCS, PAGES, DUMPS, SURFACES);
const row = (pid: number) => ROWS.find((r) => r.pid === pid);

describe("what each process of the desk holds", () => {
  it("is one row a renderer with its surfaces, app, footprint and script heap, the largest first", () => {
    const renderers = ROWS.filter((r) => r.kind === "renderer");
    expect(renderers.map((r) => r.pid)).toEqual([905, 906, 907, 908]);
    expect(row(905)).toEqual({
      pid: 905,
      kind: "renderer",
      app: "desk",
      surfaces: ["the desk's page", "endue.mail's own page"],
      rssMb: 330,
      footprintMb: 180,
      scriptMb: 60,
      blinkMb: 20,
      nodes: 5200,
      holds: { v8: 80, malloc: 40, blink_gc: 20, cc: 8 },
    });
    expect(row(907)).toMatchObject({
      app: "endue.launcher",
      surfaces: ["endue.launcher (overlay, out of sight)"],
      footprintMb: 35,
      scriptMb: 5,
    });
  });

  it("counts a heap that pages share once, and a worker's beside its page's", () => {
    expect(row(906)).toMatchObject({
      app: "endue.mail",
      surfaces: ["endue.mail (window, 40 % in sight)", "worker /endue.mail/ui/sync.js"],
      scriptMb: 15,
      blinkMb: 5,
      nodes: 300,
    });
  });

  it("says so of a renderer with no page it can name", () => {
    expect(row(908)).toMatchObject({ app: null, surfaces: [], scriptMb: null, nodes: null });
    expect(markdown(ROWS)).toContain("| no page DevTools names | - | renderer 908 | 20.0 | 90.0 |");
  });

  it("has the browser, the GPU and the rest too, so that the rows add up to the run's total", () => {
    expect(ROWS.map((r) => r.kind)).toEqual([
      "browser",
      "gpu-process",
      "renderer",
      "renderer",
      "utility:network.mojom.NetworkService",
      "renderer",
      "renderer",
      "other",
    ]);
    expect(ROWS.reduce((sum, r) => sum + r.rssMb, 0)).toBeCloseTo(rssMb(PROCS), 1);
    expect(row(909)).toMatchObject({ footprintMb: null, rssMb: 2 });
  });

  it("refuses rows over 5 % from the renderers' total, with both numbers", () => {
    const total = kinds(PROCS).renderer?.rssMb ?? 0;
    expect(total).toBe(670);
    expect(() => checkTotal(ROWS, total)).not.toThrow();
    expect(() => checkTotal(ROWS, total / 1.04)).not.toThrow();
    const short = ROWS.filter((r) => r.pid !== 908);
    expect(() => checkTotal(short, total)).toThrow(/580 MB.*670 MB/);
    expect(() => checkTotal(ROWS, 600)).toThrow(/670 MB.*600 MB/);
    expect(() => checkTotal([], 670)).toThrow(/0 MB.*670 MB/);
  });
});

describe("a page's name in the table", () => {
  const named = (page: Partial<Page>, more: Page[] = []) => {
    const whole = { id: "P", type: "page", title: "", url: "", ...page, pid: 906 };
    const of = { ...whole, isolate: "x", scriptBytes: 0 };
    const [first] = holders(
      [{ pid: 906, ppid: 1, rssKb: 1, name: "x" }],
      [of, ...more],
      new Map(),
      [...SURFACES, { id: "endue.notes@2", placement: "window", seen: 100 }],
    );
    return [first?.app, first?.surfaces[0]];
  };

  it("comes from its URL and the desk's own list of surfaces", () => {
    expect(named({ url: "desk-app://app/index.html?view=palette" })).toEqual([
      "desk",
      "the palette's page",
    ]);
    expect(named({ url: "desk-app-surface://main--2.endue-notes/endue.notes/ui/a.html" })).toEqual([
      "endue.notes",
      "endue.notes@2 (window, 100 % in sight)",
    ]);
    expect(named({ url: "desk-app-surface://main.x-y/x.y/ui/a.html" })).toEqual([
      "x.y",
      "x.y (not on the desk's list)",
    ]);
    expect(named({ url: "desk-app-surface://localhost/_desk/palette/index.html" })).toEqual([
      "desk",
      "/_desk/palette/index.html",
    ]);
    expect(named({ url: "https://example.com/a" })).toEqual(["web", "https://example.com/a"]);
  });

  it("is its page's app's where it is a frame in one", () => {
    const page = { ...(PAGES[2] as Page), pid: 1 };
    const frame = { type: "iframe", parentId: page.id, url: "about:srcdoc" };
    expect(named(frame, [page])).toEqual(["endue.mail", "iframe srcdoc"]);
  });

  it("says how much of a surface is in sight: nothing of one that is hidden or covered", () => {
    const listed = [
      { id: "endue.mail", placement: "window", visible: true },
      { id: "endue.git", placement: "window", visible: true },
      { id: "endue.launcher", placement: "overlay", visible: false },
      { id: "desk.views", placement: "overlay", visible: true },
    ];
    const rect = [0, 0, 100, 100];
    const drawn = {
      "main.endue-mail": {
        app: "endue.mail",
        rect,
        pieces: [
          [0, 0, 20, 100],
          [50, 0, 20, 100],
        ],
      },
      "main.endue-git": { app: "endue.git", rect, pieces: [] },
      "main.endue-launcher": { app: "endue.launcher", rect, pieces: [rect] },
    };
    expect(surfacesOf(listed, drawn)).toEqual([
      { id: "endue.mail", placement: "window", seen: 40 },
      { id: "endue.git", placement: "window", seen: 0 },
      { id: "endue.launcher", placement: "overlay", seen: 0 },
      { id: "desk.views", placement: "overlay", seen: 0 },
    ]);
  });
});

// DevTools' trace: a page's own mark in its renderer, and Chromium's dump of each process.
const size = (bytes: number) => ({ type: "scalar", units: "bytes", value: bytes.toString(16) });
const allocator = (bytes: number) => ({ attrs: { effective_size: size(bytes) } });
const EVENTS: TraceEvent[] = [
  { ph: "M", name: "process_name", pid: 905 },
  { ph: "I", name: "endue-holder:D", pid: 905, args: {} },
  { ph: "I", name: "endue-holder:M", pid: 906, args: {} },
  {
    ph: "v",
    name: "periodic_interval",
    pid: 905,
    args: { dumps: { process_totals: { private_footprint_bytes: (180 * MB).toString(16) } } },
  },
  {
    ph: "v",
    name: "periodic_interval",
    pid: 905,
    args: {
      dumps: {
        allocators: {
          blink_gc: allocator(20 * MB),
          v8: allocator(80 * MB),
          "v8/main": allocator(70 * MB),
          mojo: { attrs: {} },
          skia: allocator(12),
        },
      },
    },
  },
  {
    ph: "v",
    name: "periodic_interval",
    pid: 902,
    args: { dumps: { allocators: { global: allocator(9 * MB) } } },
  },
];

describe("the trace of the browser", () => {
  it("says which process each page marked it from", () => {
    expect([...pidsOf(EVENTS)]).toEqual([
      ["D", 905],
      ["M", 906],
    ]);
  });

  it("says each process's footprint and who allocated it, the largest first", () => {
    const dumps = dumpsOf(EVENTS);
    expect(dumps.get(905)).toEqual({ footprintMb: 180, holds: { v8: 80, blink_gc: 20 } });
    expect(Object.keys(dumps.get(905)?.holds ?? {})).toEqual(["v8", "blink_gc"]);
    // What processes share is no one process's.
    expect(dumps.get(902)).toEqual({ footprintMb: null, holds: {} });
    expect(dumps.get(906)).toBeUndefined();
  });
});

describe("the table as Markdown", () => {
  it("has a line a process, the largest first, and their sum", () => {
    const lines = markdown(ROWS).split("\n");
    expect(lines[0]).toMatch(/^\| Surfaces \| App \| Process \| Footprint \(MB\) \| RSS \(MB\) \|/);
    expect(lines).toHaveLength(2 + ROWS.length + 1);
    expect(lines[4]).toBe(
      "| the desk's page, endue.mail's own page | desk | renderer 905 | 180.0 | 330.0 | 60.0 | 20.0 | 5200 | v8 80.0, malloc 40.0, blink_gc 20.0 |",
    );
    expect(lines.at(-1)).toBe("| 8 processes | | | 880.0 | 1230.0 | 80.0 | 27.0 | | |");
  });
});
