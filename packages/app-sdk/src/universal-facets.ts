// Facets (ADR 0544): what each entry of a universal view holds, read from other apps' commands with
// the entry's fields as args. Only the entries in view ask: when they come into view, when they
// change, when an event names them, and every `refresh` seconds after; none while the page is
// hidden. A facet whose command is not there, is refused or answers unsupported is "off": it is
// asked no more, and drawn nowhere.
import type {
  ItemCondition,
  UniversalEntry,
  UniversalFacet,
  UniversalFacetValue,
} from "@endue-ai/bridge";
import { at, fillArgs } from "./universal-args";
import { clockOf } from "./universal-clock";

/** One kept item as a row of the list form. */
export interface FacetItem {
  title: string;
  detail: string;
  item: unknown;
}

/** What one facet found for one entry. */
export interface FacetValue {
  id: string;
  /** The items kept. */
  count: number;
  /** The aggregate: the count, the sum, the latest or the largest value; null without one. */
  value: number | null;
  /** Each kept item's value as text, lists spread, each once. */
  values: string[];
  /** The command's answer, which a facet's text reads as {answer.<path>}. */
  answer: unknown;
  items: FacetItem[];
}

/** Every entry's facets by its key, and the facets that are off. */
export interface FacetState {
  values: ReadonlyMap<string, readonly FacetValue[]>;
  off: readonly string[];
}

/** An entry in view, by the key the element draws it with. */
export interface Shown {
  key: string;
  entry: UniversalEntry;
}

/** The codes of a command that is not there, refused, or that cannot answer here. */
const OFF = new Set(["unknown_command", "not_found", "permission_denied", "unsupported"]);
const DEFAULT_REFRESH = 10;

/** Every value at a dotted path, a list spread wherever a step lands on one. */
export function spread(value: unknown, path: string | undefined): unknown[] {
  let found: unknown[] = Array.isArray(value) ? value : [value];
  if (!path) return found;
  for (const part of path.split(".")) {
    found = found.flatMap((each) => {
      if (each === null || typeof each !== "object") return [];
      const next = (each as Record<string, unknown>)[part];
      return next === undefined ? [] : Array.isArray(next) ? next : [next];
    });
  }
  return found;
}

/** An answer's items: at `entries`, else the list, a universal data's entries, or the answer. */
export function facetItems(facet: Pick<UniversalFacet, "entries">, answer: unknown): unknown[] {
  if (facet.entries) return spread(answer, facet.entries);
  if (Array.isArray(answer)) return answer;
  const entries = (answer as { entries?: unknown } | null)?.entries;
  if (Array.isArray(entries)) return entries;
  return answer === undefined || answer === null ? [] : [answer];
}

const comparable = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  const time = /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? value : time;
};
const same = (a: unknown, b: unknown) =>
  comparable(a) === comparable(b) || (a !== undefined && JSON.stringify(a) === JSON.stringify(b));

/** Whether one condition holds on a record. */
export function holdsOn(record: unknown, { field, op, value }: ItemCondition): boolean {
  const actual = at(record as Record<string, unknown>, field);
  const [x, y] = [comparable(actual), comparable(value)];
  const ordered =
    (typeof x === "number" && typeof y === "number") ||
    (typeof x === "string" && typeof y === "string");
  switch (op) {
    case "eq":
      return same(actual, value);
    case "ne":
      return !same(actual, value);
    case "lt":
      return ordered && (x as number) < (y as number);
    case "lte":
      return ordered && (x as number) <= (y as number);
    case "gt":
      return ordered && (x as number) > (y as number);
    case "gte":
      return ordered && (x as number) >= (y as number);
    case "in":
      return Array.isArray(value) && value.some((each) => same(actual, each));
    case "contains":
      if (typeof actual === "string") return typeof value === "string" && actual.includes(value);
      return Array.isArray(actual) && actual.some((each) => same(each, value));
    case "exists": {
      const there = actual !== undefined && actual !== null && actual !== "";
      return value === false ? !there : there;
    }
    default:
      return false;
  }
}

/** A facet's args for an entry: templates over the entry and the clock. */
export function facetArgs(
  facet: Pick<UniversalFacet, "args">,
  entry: UniversalEntry,
  clock: { now: number; zone?: string },
): Record<string, unknown> {
  const scope = { ...clockOf(clock.now, clock.zone), ...entry };
  return fillArgs(facet.args ?? {}, scope) as Record<string, unknown>;
}

/** An item's value: the number (or list) at one path, or the numbers at several added. */
function itemValue(item: unknown, path: UniversalFacetValue | undefined): unknown {
  const record = item as Record<string, unknown>;
  if (path === undefined) return at(record, "value");
  if (typeof path === "string") return at(record, path);
  const numbers = path.map((each) => at(record, each)).filter((n) => typeof n === "number");
  return numbers.length === 0 ? undefined : numbers.reduce((sum, n) => sum + (n as number), 0);
}

const text = (value: unknown): string =>
  value === undefined || value === null
    ? ""
    : Array.isArray(value)
      ? value.map(text).join(", ")
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);

/** What a facet found in an answer for an entry. */
export function facetValue(
  facet: UniversalFacet,
  answer: unknown,
  entry: UniversalEntry,
): FacetValue {
  const where = (fillArgs(facet.where ?? [], entry) as ItemCondition[]) ?? [];
  const kept = facetItems(facet, answer).filter((item) => where.every((c) => holdsOn(item, c)));
  const map = facet.map ?? {};
  const raw = kept.map((item) => itemValue(item, map.value));
  const numbers = raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const aggregate = facet.aggregate ?? "count";
  let value: number | null = null;
  if (aggregate === "count") value = kept.length;
  else if (numbers.length > 0 && aggregate === "sum") value = numbers.reduce((a, b) => a + b, 0);
  else if (numbers.length > 0 && aggregate === "max") value = Math.max(...numbers);
  else if (aggregate === "latest") {
    const start = map.start ?? "start";
    const dated = kept
      .map((item, index) => ({
        item,
        index,
        at: comparable(at(item as Record<string, unknown>, start)),
      }))
      .sort((a, b) =>
        typeof a.at === "number" && typeof b.at === "number" ? a.at - b.at : a.index - b.index,
      );
    const last = dated.at(-1);
    const found = last ? itemValue(last.item, map.value) : undefined;
    value = typeof found === "number" ? found : null;
  }
  const values = [...new Set(raw.flatMap((v) => (Array.isArray(v) ? v : [v])).map(text))].filter(
    Boolean,
  );
  const items = kept.map((item) => ({
    title: text(at(item as Record<string, unknown>, map.title ?? "title")),
    detail: text(map.detail ? at(item as Record<string, unknown>, map.detail) : undefined),
    item,
  }));
  return { id: facet.id, count: kept.length, value, values, answer, items };
}

/** Whether a failure means the facet's source is off here. */
export const isOff = (error: unknown) =>
  OFF.has(String((error as { code?: unknown } | null)?.code ?? ""));

export interface FacetsDeps {
  run(command: string, args: Record<string, unknown>): Promise<unknown>;
  publish(state: FacetState): void;
  now(): number;
  zone?: string;
  /** Whether the page is out of sight: then nothing is asked. */
  hidden(): boolean;
}

/** The facets of one open view: which entries are in view, what each has, and when to ask again. */
export function facetLoader(facets: readonly UniversalFacet[], deps: FacetsDeps) {
  const values = new Map<string, Map<string, FacetValue>>();
  const asked = new Map<string, number>();
  const busy = new Set<string>();
  const off = new Set<string>();
  const seen = new Map<string, string>();
  // One call for the facets (and entries) that ask the same command with the same args at once.
  const flying = new Map<string, Promise<unknown>>();
  const call = (command: string, args: Record<string, unknown>) => {
    const key = `${command}\u0000${JSON.stringify(args)}`;
    const found = flying.get(key);
    if (found) return found;
    const asked = deps.run(command, args).finally(() => flying.delete(key));
    flying.set(key, asked);
    return asked;
  };
  let shown: Shown[] = [];
  let extra: Shown[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let open = true;
  const slot = (key: string, facet: UniversalFacet) => `${key}\u0000${facet.id}`;
  const every = (facet: UniversalFacet) => (facet.refresh ?? DEFAULT_REFRESH) * 1000;
  const state = (): FacetState => ({
    values: new Map([...values].map(([key, byId]) => [key, [...byId.values()]])),
    off: [...off],
  });
  const inView = () => {
    const all = new Map<string, Shown>();
    for (const one of [...shown, ...extra]) all.set(one.key, one);
    return [...all.values()];
  };
  const put = (key: string, value: FacetValue | null, id: string) => {
    const byId = values.get(key) ?? new Map<string, FacetValue>();
    if (value) byId.set(id, value);
    else byId.delete(id);
    if (byId.size > 0) values.set(key, byId);
    else values.delete(key);
  };

  const ask = async ({ key, entry }: Shown, facet: UniversalFacet) => {
    const at = slot(key, facet);
    if (busy.has(at) || off.has(facet.id)) return;
    if (!(facet.when ?? []).every((c) => holdsOn(entry, c))) {
      asked.set(at, deps.now());
      if (values.get(key)?.has(facet.id)) {
        put(key, null, facet.id);
        deps.publish(state());
      }
      return;
    }
    busy.add(at);
    asked.set(at, deps.now());
    try {
      const args = facetArgs(facet, entry, {
        now: deps.now(),
        ...(deps.zone ? { zone: deps.zone } : {}),
      });
      const answer = await call(facet.command, args);
      if ((answer as { unsupported?: unknown } | null)?.unsupported === true) off.add(facet.id);
      else put(key, facetValue(facet, answer, entry), facet.id);
    } catch (error) {
      // A failure that is not "off" keeps what was found before.
      if (isOff(error)) off.add(facet.id);
    } finally {
      busy.delete(at);
    }
    if (off.has(facet.id)) for (const each of values.keys()) put(each, null, facet.id);
    if (!open) return;
    deps.publish(state());
    // The entry changed, or an event named it, while it was being asked about: ask again.
    if (!asked.has(at)) pump();
  };

  const pump = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!open || deps.hidden()) return;
    const now = deps.now();
    let next = Number.POSITIVE_INFINITY;
    for (const one of inView())
      for (const facet of facets) {
        if (off.has(facet.id)) continue;
        const due = (asked.get(slot(one.key, facet)) ?? Number.NEGATIVE_INFINITY) + every(facet);
        if (due <= now) void ask(one, facet);
        next = Math.min(next, due <= now ? now + every(facet) : due);
      }
    if (Number.isFinite(next)) timer = setTimeout(pump, Math.max(0, next - now));
  };

  /** Entries whose fields changed since they were last asked about are asked again. */
  const take = (list: Shown[]) => {
    for (const { key, entry } of list) {
      const now = JSON.stringify(entry);
      if (seen.get(key) !== now) for (const facet of facets) asked.delete(slot(key, facet));
      seen.set(key, now);
    }
  };

  return {
    /** The entries the element has in view now. */
    view(list: Shown[]) {
      take(list);
      shown = list;
      pump();
    },
    /** The entries the page shows itself (a detail), or none. */
    also(list: Shown[] | null) {
      take(list ?? []);
      extra = list ?? [];
      pump();
    },
    /** A bridge event: the entries a facet's `changed` names are asked again. */
    event(name: string, data: unknown) {
      let hit = false;
      for (const facet of facets) {
        if (facet.changed?.event !== name) continue;
        const ids = new Set(spread(data, facet.changed.ids).map(String));
        for (const one of inView())
          if (ids.has(String(one.entry.id))) {
            asked.delete(slot(one.key, facet));
            hit = true;
          }
      }
      if (hit) pump();
    },
    /** The page came back into sight. */
    wake: pump,
    state,
    close() {
      open = false;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

export type FacetLoader = ReturnType<typeof facetLoader>;
