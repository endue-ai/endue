// What each of the desk's processes holds (#932): a row a process, with the surfaces it shows, whose
// they are, its RSS from `ps`, its footprint, and its pages' heaps. DevTools names the pages, and a
// trace of the whole browser says the rest (support/holders.ts): which process a page is in, from a
// mark the page made, and Chromium's own account of each process's memory. Pure: holders.test.ts.
import { kindOf, type Proc, rssMb } from "./memory";
import { round1 } from "./stats";

/** A page, a frame in one or a worker, as DevTools lists it and as it answered. */
export interface Page {
  /** Its DevTools target. */
  id: string;
  /** A frame's or a worker's page. */
  parentId?: string;
  type: string;
  url: string;
  title: string;
  pid?: number;
  /** Its script engine: the pages of a process share one, a worker has its own. */
  isolate?: string;
  scriptBytes?: number;
  /** Blink's own objects, which are not on the script heap (#1039). */
  blinkBytes?: number;
  /** The DOM nodes of its process. */
  nodes?: number;
}

/** A surface of the desk. */
export interface Surface {
  id: string;
  /** `window`, `overlay` or an edge. */
  placement: string;
  /** How much of it a person can see, in %. */
  seen: number;
}

/** The surfaces as the compositor draws them (`compositor_stats`), by host. */
export type Drawn = Record<
  string,
  {
    app: string;
    rect: number[] | null;
    /** The parts of it that nothing covers. */
    pieces: number[][];
  }
>;

/** Chromium's account of a process: its footprint, and what each part of Chromium holds, in MB. */
export interface Dump {
  footprintMb: number | null;
  holds: Record<string, number>;
}

/** What one process holds. */
export interface Holder {
  pid: number;
  kind: string;
  app: string | null;
  surfaces: string[];
  rssMb: number;
  footprintMb: number | null;
  scriptMb: number | null;
  blinkMb: number | null;
  nodes: number | null;
  holds: Record<string, number>;
}

/** An event of a DevTools trace. */
export interface TraceEvent {
  ph: string;
  name: string;
  pid: number;
  args?: {
    dumps?: {
      process_totals?: { private_footprint_bytes?: string };
      allocators?: Record<string, { attrs?: { effective_size?: { value: string } } }>;
    };
  };
}

/** The mark a page makes in the trace: this, then its target. */
export const MARK = "endue-holder:";
/** The title of a window's own page: this, then the window (ADR 0201). */
const WINDOW = "desk-window:";
/** How far the renderers' rows may be from the renderers' total the run reports. */
const APART = 0.05;

/** The sizes of a row, in the table's order. */
const SIZES = ["footprintMb", "rssMb", "scriptMb", "blinkMb"] as const;

const mb = (bytes: number) => round1(bytes / 2 ** 20);
const hexMb = (hex: string) => mb(Number.parseInt(hex, 16));

/** The process each page marked the trace from, by the page's target. */
export function pidsOf(events: readonly TraceEvent[]): Map<string, number> {
  const marks = events.filter((e) => e.name.startsWith(MARK));
  return new Map(marks.map((e) => [e.name.slice(MARK.length), e.pid]));
}

/** Chromium's account of each process in the trace. */
export function dumpsOf(events: readonly TraceEvent[]): Map<number, Dump> {
  const dumps = new Map<number, Dump>();
  for (const { ph, pid, args } of events) {
    if (ph !== "v") continue;
    const dump = dumps.get(pid) ?? { footprintMb: null, holds: {} };
    const footprint = args?.dumps?.process_totals?.private_footprint_bytes;
    if (footprint) dump.footprintMb = hexMb(footprint);
    const held = Object.entries(args?.dumps?.allocators ?? {})
      // A name with a slash is a part of another; `global` is what processes share.
      .filter(([name]) => !name.includes("/") && name !== "global")
      .map(([name, { attrs }]) => [name, hexMb(attrs?.effective_size?.value ?? "0")] as const)
      .filter(([, size]) => size > 0)
      .sort((a, b) => b[1] - a[1]);
    Object.assign(dump.holds, Object.fromEntries(held));
    dumps.set(pid, dump);
  }
  return dumps;
}

const area = ([, , w = 0, h = 0]: number[]) => w * h;

/** The surfaces the desk lists (`desk.inspect.open`), and how much of each the compositor shows. */
export function surfacesOf(
  listed: readonly { id: string; placement: string; visible: boolean }[],
  drawn: Drawn,
): Surface[] {
  return listed.map(({ id, placement, visible }) => {
    const at = Object.values(drawn).find((d) => d.app === id);
    const whole = area(at?.rect ?? []);
    const open = (at?.pieces ?? []).reduce((sum, piece) => sum + area(piece), 0);
    const seen = visible && whole > 0 ? Math.round((open / whole) * 100) : 0;
    return { id, placement, seen };
  });
}

/** Whose `page` is and what to call it. */
function nameOf(
  page: Page,
  pages: readonly Page[],
  surfaces: readonly Surface[],
): { app: string; surface: string } {
  const url = URL.parse(page.url);
  const parent = pages.find((p) => p.id === page.parentId);
  if (parent) {
    const { app } = nameOf(parent, pages, surfaces);
    return { app, surface: `${page.type} ${url?.pathname ?? ""}`.trim() };
  }
  if (page.title.startsWith(WINDOW)) {
    return { app: "desk", surface: `${page.title.slice(WINDOW.length)}'s own page` };
  }
  if (url?.protocol === "desk-app:") {
    return { app: "desk", surface: `the ${url.searchParams.get("view") ?? "desk"}'s page` };
  }
  if (url?.protocol !== "desk-app-surface:") return { app: "web", surface: page.url };
  const app = url.pathname.split("/")[1] ?? "";
  if (app === "_desk") return { app: "desk", surface: url.pathname };
  // An app's second window is `<app>@2` on the host `<surface>--2.<app label>` (ADR 0212).
  const nth = /^[^.]*--(\d+)\./.exec(url.host)?.[1];
  const id = nth ? `${app}@${nth}` : app;
  const surface = surfaces.find((s) => s.id === id);
  if (!surface) return { app, surface: `${id} (not on the desk's list)` };
  const seen = surface.seen > 0 ? `${surface.seen} % in sight` : "out of sight";
  return { app, surface: `${id} (${surface.placement}, ${seen})` };
}

/** The sum in MB, or null where no page answered. */
function sumMb(values: readonly (number | undefined)[]): number | null {
  const known = values.filter((v) => v !== undefined);
  return known.length > 0 ? mb(known.reduce((sum, v) => sum + v, 0)) : null;
}

const sizeOf = (row: Holder) => row.footprintMb ?? row.rssMb;

/** A row for each process of the tree `procs` (root first, as `treeOf` gives it), the largest first. */
export function holders(
  procs: readonly Proc[],
  pages: readonly Page[],
  dumps: ReadonlyMap<number, Dump>,
  surfaces: readonly Surface[],
): Holder[] {
  const [root] = procs;
  if (!root) return [];
  const rows = procs.map((proc): Holder => {
    const mine = pages.filter((p) => p.pid === proc.pid);
    const names = mine.map((p) => nameOf(p, pages, surfaces));
    const heaps = [...new Map(mine.map((p) => [p.isolate, p])).values()];
    const nodes = mine.flatMap((p) => p.nodes ?? []);
    const dump = dumps.get(proc.pid);
    return {
      pid: proc.pid,
      kind: kindOf(proc, root),
      app: [...new Set(names.map((n) => n.app))].join(", ") || null,
      surfaces: names.map((n) => n.surface),
      rssMb: rssMb([proc]),
      footprintMb: dump?.footprintMb ?? null,
      scriptMb: sumMb(heaps.map((p) => p.scriptBytes)),
      blinkMb: sumMb(heaps.map((p) => p.blinkBytes)),
      nodes: nodes.length > 0 ? Math.max(...nodes) : null,
      holds: dump?.holds ?? {},
    };
  });
  return rows.sort((a, b) => sizeOf(b) - sizeOf(a));
}

/** Refuse rows whose renderers are not the ones the run reports `totalMb` of RSS for. */
export function checkTotal(rows: readonly Holder[], totalMb: number): void {
  const renderers = rows.filter((r) => r.kind === "renderer");
  const sum = round1(renderers.reduce((all, r) => all + r.rssMb, 0));
  if (Math.abs(sum - totalMb) <= totalMb * APART) return;
  throw new Error(
    `the table's renderers hold ${sum} MB and the run's ${totalMb} MB, over ${APART * 100} % apart`,
  );
}

const HEAD = `\
| Surfaces | App | Process | Footprint (MB) | RSS (MB) | Script heap (MB) | Blink heap (MB) | DOM nodes | Most of it (MB) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |`;

/** The rows as a Markdown table, with their sum. */
export function markdown(rows: readonly Holder[]): string {
  const size = (value: number | null) => value?.toFixed(1) ?? "-";
  const lines = rows.map((row) => {
    const none = row.kind === "renderer" ? "no page DevTools names" : "-";
    const most = Object.entries(row.holds).slice(0, 3);
    const cells = [
      row.surfaces.join(", ").replaceAll("|", "\\|") || none,
      row.app ?? "-",
      `${row.kind} ${row.pid}`,
      ...SIZES.map((key) => size(row[key])),
      row.nodes ?? "-",
      most.map(([name, held]) => `${name} ${size(held)}`).join(", ") || "-",
    ];
    return `| ${cells.join(" | ")} |`;
  });
  const sums = SIZES.map((key) => size(rows.reduce((sum, row) => sum + (row[key] ?? 0), 0)));
  return [HEAD, ...lines, `| ${rows.length} processes | | | ${sums.join(" | ")} | | |`].join("\n");
}
