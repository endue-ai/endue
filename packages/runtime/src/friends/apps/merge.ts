/**
 * What two people changed in the same thing, put together (ADR 0964): `merge` takes what both had,
 * what the owner has now and what the friend has now. An app's data is plain JSON without marks of
 * who changed what, so the parts are found by likeness: an object by its fields, a list by the items
 * that stayed, a text by its lines. What only one of them touched is taken from them; where both
 * touched the same, the owner's stands, but what one changed and the other took away stays. `touched`
 * says which items of a list, or fields of an object, are new or other than before, for the page to
 * light them. Pure.
 */

type Fields = Record<string, unknown>;

/** Lists longer than this, the part that differs, are not matched item by item. */
const MATCH_MOST = 1000;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  const names = Object.keys(a).filter((name) => a[name] !== undefined);
  return (
    names.length === Object.keys(b).filter((name) => b[name] !== undefined).length &&
    names.every((name) => same(a[name], b[name]))
  );
}

/** What stands for an item among others: its own id where it has one. */
function idOf(item: unknown): string | undefined {
  if (!isFields(item)) return undefined;
  const { id } = item;
  return typeof id === "string" || typeof id === "number" ? `${typeof id}:${id}` : undefined;
}

const kind = (item: unknown) => isFields(item) || Array.isArray(item);

/** A value that tells an item from the others: no yes or no, nothing empty. */
const tells = (value: unknown) =>
  value !== undefined && value !== null && value !== "" && typeof value !== "boolean";

/** Whether an item says anything: an empty row is not the other's empty row. */
const said = (item: unknown): boolean =>
  typeof item === "object" && item !== null ? Object.values(item).some(said) : tells(item);

/** The same item, maybe changed: by its id, else by half of what tells it from the others. */
function alike(a: unknown, b: unknown): boolean {
  const [one, other] = [idOf(a), idOf(b)];
  if (one !== undefined || other !== undefined) return one === other;
  if (!(Array.isArray(a) && Array.isArray(b)) && !(isFields(a) && isFields(b))) return false;
  const [x, y] = [a, b] as [Fields, Fields];
  const names = [...new Set([...Object.keys(x), ...Object.keys(y)])];
  const telling = names.filter((name) => tells(x[name]) || tells(y[name]));
  const kept = telling.filter((name) => same(x[name], y[name])).length;
  return kept > 0 && kept * 2 >= telling.length;
}

/** For each item of `before`, where it is in `after`, or -1: in order, the longest run that stayed. */
function match(before: readonly unknown[], after: readonly unknown[]): number[] {
  const found: number[] = before.map(() => -1);
  let from = 0;
  while (from < before.length && from < after.length && same(before[from], after[from])) {
    found[from] = from;
    from += 1;
  }
  let [end, last] = [before.length, after.length];
  while (end > from && last > from && same(before[end - 1], after[last - 1])) {
    end -= 1;
    last -= 1;
    found[end] = last;
  }
  const [rows, columns] = [end - from, last - from];
  if (rows > 0 && columns > 0 && rows <= MATCH_MOST && columns <= MATCH_MOST) {
    // The longest common run, read from the front.
    const long = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1));
    const at = (r: number, c: number) => long[r]?.[c] ?? 0;
    const equal = (r: number, c: number) => {
      const [a, b] = [before[from + r], after[from + c]];
      const id = idOf(a);
      return id === undefined ? same(a, b) : id === idOf(b);
    };
    for (let r = rows - 1; r >= 0; r -= 1)
      for (let c = columns - 1; c >= 0; c -= 1)
        (long[r] as Uint16Array)[c] = equal(r, c)
          ? at(r + 1, c + 1) + 1
          : Math.max(at(r + 1, c), at(r, c + 1));
    let [r, c] = [0, 0];
    while (r < rows && c < columns) {
      if (equal(r, c)) {
        found[from + r] = from + c;
        r += 1;
        c += 1;
      } else if (at(r + 1, c) >= at(r, c + 1)) r += 1;
      else c += 1;
    }
  }
  pair(before, after, found);
  return found;
}

/**
 * Between two items that stayed, the ones left over that are alike are the same ones, changed; so
 * are those that are as many as before, one for one, where nothing says which is which.
 */
function pair(before: readonly unknown[], after: readonly unknown[], found: number[]): void {
  let next = 0;
  for (let i = 0; i < before.length; i += 1) {
    if ((found[i] as number) >= 0) {
      next = (found[i] as number) + 1;
      continue;
    }
    let end = i;
    while (end < before.length && (found[end] as number) < 0) end += 1;
    const stop = found[end] ?? after.length;
    const many = end - i === stop - next;
    for (let k = i, j = next; k < end; k += 1) {
      const there = after.findIndex((item, at) => at >= j && at < stop && alike(before[k], item));
      if (there < 0) continue;
      found[k] = there;
      j = there + 1;
    }
    const free = found.slice(i, end).every((at) => at < 0);
    if (many && free)
      for (let k = 0; k < end - i; k += 1) {
        const [a, b] = [before[i + k], after[next + k]];
        if (kind(a) && kind(b) && idOf(a) === idOf(b)) found[i + k] = next + k;
      }
    i = end - 1;
    if (end < before.length) next = found[end] as number;
  }
}

/** Where the items of a list stand in a later one: those still in their order, and those moved. */
interface Places {
  stayed: number[];
  moved: Map<number, number>;
  /** The places in the later list of what is new there or was moved, by the item they follow. */
  after: Map<number, number[]>;
}

function places(
  before: readonly unknown[],
  list: readonly unknown[],
  other: readonly unknown[],
): Places {
  const has = (all: readonly unknown[], item: unknown) => all.some((one) => alike(one, item));
  const stayed = match(before, list).map((at, i) => {
    const item = list[at];
    // It stands where another one stood, but it is new or was moved there: the other end has it, or
    // it was in the list before.
    const replaced = at >= 0 && !same(before[i], item) && !alike(before[i], item);
    return replaced && (has(other, item) || has(before, item)) ? -1 : at;
  });
  const owner = new Map(stayed.map((at, i) => [at, i]));
  const loose = new Set(list.map((_, at) => at).filter((at) => !owner.has(at)));
  const moved = new Map<number, number>();
  for (const is of [same, alike])
    stayed.forEach((at, i) => {
      if (at >= 0 || moved.has(i)) return;
      for (const there of loose) {
        if (!is(before[i], list[there])) continue;
        moved.set(i, there);
        loose.delete(there);
        break;
      }
    });
  const after = new Map<number, number[]>();
  let last = -1;
  list.forEach((_, at) => {
    const known = owner.get(at);
    if (known === undefined) after.set(last, [...(after.get(last) ?? []), at]);
    else last = known;
  });
  return { stayed, moved, after };
}

function lists(base: readonly unknown[], owner: readonly unknown[], friend: readonly unknown[]) {
  const [ours, theirs] = [places(base, owner, friend), places(base, friend, owner)];
  const merged: unknown[] = [];
  /** The item both had, as it is now; what one took away is there only if the other changed it. */
  const put = (i: number) => {
    const at = ({ stayed, moved }: Places) => moved.get(i) ?? (stayed[i] as number);
    const [a, b, was] = [at(ours), at(theirs), base[i]];
    if (a >= 0 && b >= 0) {
      const [x, y] = [owner[a], friend[b]];
      // Each made something else of it, or put something else in its place: neither is lost.
      const other = [was, y].every((o) => !alike(x, o)) && !alike(was, y) && said(x) && said(y);
      if (kind(was) && kind(x) && kind(y) && other) merged.push(x, y);
      else merged.push(merge(was, x, y));
    } else if (a >= 0 && !same(was, owner[a])) merged.push(owner[a]);
    else if (b >= 0 && !same(was, friend[b])) merged.push(friend[b]);
  };
  const [ourMoves, theirMoves] = [ours, theirs].map(
    ({ moved }) => new Map([...moved].map(([i, at]) => [at, i])),
  ) as [Map<number, number>, Map<number, number>];
  // What both added alike is one thing: it went over, or both had the same thought.
  const twins = new Map<number, number>();
  const fresh = ({ after }: Places, moves: Map<number, number>) =>
    [...after.values()].flat().filter((at) => !moves.has(at));
  const left = new Set(fresh(theirs, theirMoves));
  for (const is of [same, alike])
    for (const at of fresh(ours, ourMoves)) {
      const twin = twins.has(at) ? undefined : [...left].find((b) => is(owner[at], friend[b]));
      if (twin === undefined || !said(owner[at])) continue;
      twins.set(at, twin);
      left.delete(twin);
    }
  const news = (after: number) => {
    for (const at of ours.after.get(after) ?? []) {
      const i = ourMoves.get(at);
      const twin = twins.get(at);
      if (i !== undefined) put(i);
      else merged.push(twin === undefined ? owner[at] : merge(undefined, owner[at], friend[twin]));
    }
    for (const at of theirs.after.get(after) ?? []) {
      const i = theirMoves.get(at);
      // Moved by both: it stands where the owner put it.
      if (i === undefined ? left.has(at) : !ours.moved.has(i))
        if (i === undefined) merged.push(friend[at]);
        else put(i);
    }
  };
  news(-1);
  base.forEach((_, i) => {
    if (!ours.moved.has(i) && !theirs.moved.has(i)) put(i);
    news(i);
  });
  return merged;
}

/** What both changed of `base`, together; the owner's where they changed the same thing. */
export function merge(base: unknown, owner: unknown, friend: unknown): unknown {
  if (same(owner, friend) || same(base, friend)) return owner;
  if (same(base, owner)) return friend;
  if (Array.isArray(owner) && Array.isArray(friend))
    return lists(Array.isArray(base) ? base : [], owner, friend);
  if (isFields(owner) && isFields(friend)) {
    const was = isFields(base) ? base : {};
    const names = new Set([...Object.keys(owner), ...Object.keys(friend)]);
    const merged: Fields = {};
    for (const name of names) {
      const value = merge(was[name], owner[name], friend[name]);
      if (value !== undefined) merged[name] = value;
    }
    return merged;
  }
  if (typeof owner === "string" && typeof friend === "string" && typeof base === "string") {
    const parts = [base, owner, friend].map((text) => text.split("\n")) as [
      string[],
      string[],
      string[],
    ];
    if (parts.some((lines) => lines.length > 1)) return lists(...parts).join("\n");
  }
  // One took it away, the other changed it: the change stays.
  return owner === undefined ? friend : owner;
}

/** Which items of a list (by place) or fields of an object are new or other in `after`. */
export function touched(before: unknown, after: unknown): Array<number | string> {
  if (Array.isArray(after)) {
    const list = Array.isArray(before) ? before : [];
    const found = match(list, after);
    const kept = new Set(found.filter((at, i) => at >= 0 && same(list[i], after[at])));
    return after.flatMap((_, at) => (kept.has(at) ? [] : [at]));
  }
  if (isFields(after)) {
    const was = isFields(before) ? before : {};
    return Object.keys(after).filter((name) => !same(was[name], after[name]));
  }
  return [];
}
