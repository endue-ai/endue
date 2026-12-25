/**
 * What the session keeps of apps the desk does not hold (ADR 0963). An app missing at a start
 * keeps the files open in it and its free windows with their slots: the record names them, they
 * are not opened or drawn, and every save names them again after what is open now. That goes on
 * while the app is missing, and once it is back until they open again, so an app that returns
 * during a run gets them at the next start. What was open as its app went missing (a removal that
 * can be undone, ADR 0929) is kept the same way. Each goes once its app is gone for good: the
 * person removed it, or it was missing for 90 days, as app.list says (`PolicyHub.keeps`).
 */
import { appOf } from "../instances";

/** What the desk knows of an app it may not hold (`PolicyHub`). */
export interface AppsKept {
  missing(app: string): boolean;
  keeps(app: string): boolean;
}

/** Entries of a list the session saves, kept for apps the desk does not hold. */
export class Carried<T> {
  readonly #kept = new Map<string, T>();
  #last = new Map<string, T>();

  constructor(
    readonly key: (item: T) => string,
    readonly app: (item: T) => string | undefined,
  ) {}

  /** What the record named of apps missing now: kept, as none of them opens. */
  restore(saved: readonly T[], apps: AppsKept): void {
    for (const item of saved) {
      const app = this.app(item);
      if (app !== undefined && apps.missing(app)) this.#kept.set(this.key(item), item);
    }
  }

  /** Whether the record named `item` for an app missing now, which the restore leaves closed. */
  held(item: T, apps: AppsKept): boolean {
    const app = this.app(item);
    return app !== undefined && apps.missing(app);
  }

  /** What to save: the entries kept for apps the desk still keeps, then those open now. */
  save(open: readonly T[], apps: AppsKept): T[] {
    const now = new Map(open.map((item) => [this.key(item), item]));
    // Open at the last save and gone since because its app went missing: kept until it is back.
    for (const [key, item] of this.#last) {
      const app = this.app(item);
      if (!now.has(key) && app !== undefined && apps.missing(app)) this.#kept.set(key, item);
    }
    this.#last = now;
    for (const [key, item] of this.#kept) {
      const app = this.app(item);
      if (now.has(key) || app === undefined || !apps.keeps(app)) this.#kept.delete(key);
    }
    return [...this.#kept.values(), ...open];
  }
}

type Slot = unknown;
type Window = [surface: string, slot: Slot];

/** A part's free windows (`shows` and `slots`, the shell's, #76) kept for apps the desk lacks. */
export class CarriedWindows {
  readonly #windows = new Carried<Window>(
    ([surface]) => surface,
    ([surface]) => appOf(surface),
  );

  restore(value: unknown, apps: AppsKept): void {
    this.#windows.restore(windowsOf(value) ?? [], apps);
  }

  /** The part's saved value with the windows kept for apps the desk lacks added to it. */
  save(value: unknown, apps: AppsKept): unknown {
    const open = windowsOf(value);
    if (!open) return value;
    const all = this.#windows.save(open, apps);
    const slots = all.filter(([, slot]) => slot !== undefined);
    const had = "slots" in (value as object);
    return {
      ...(value as object),
      shows: all.map(([surface]) => surface),
      ...(had || slots.length ? { slots: Object.fromEntries(slots) } : {}),
    };
  }
}

/** A part's `shows` with each one's slot, or nothing when it keeps no `shows` list. */
function windowsOf(value: unknown): Window[] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { shows, slots } = value as { shows?: unknown; slots?: unknown };
  if (!Array.isArray(shows)) return undefined;
  const at: Record<string, Slot> = slots && typeof slots === "object" ? { ...slots } : {};
  const ids = shows.filter((id): id is string => typeof id === "string");
  return ids.map((id) => [id, Object.hasOwn(at, id) ? at[id] : undefined]);
}
