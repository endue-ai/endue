/**
 * What an app used together keeps, on this computer (ADR 0964): one state for all its windows. A
 * page saves what it was drawn from with the person's change in it, and what a friend changed may
 * have come meanwhile, so each save is put together with that (`merge.ts`); what the page does not
 * show yet it is handed, with which items to light and whose change it was. A page says which
 * states it has, so it is always known what a save of its builds on. Pure but for what it is given.
 */
import type { StoreTap } from "../../apps-stores";
import { sizeOf, VALUE_MOST } from "../../store-value";
import { merge, same, touched } from "./merge";
import type { Data } from "./side";

/** States a page may leave unanswered. */
const TOLD_MOST = 200;

/** A state on its way to a page. */
export interface Stored {
  type: "desk:stored";
  [field: string]: unknown;
  n: number;
  key: string;
  value: unknown;
  /** The items of a list or the fields of an object that are new or other, by place or name. */
  touched: Array<number | string>;
  /** The friend who changed it. */
  by?: string;
}

export interface HeldOptions {
  /** Hand it to the page in `window`. */
  post(window: string, message: Stored): void;
  /** Write it in the app's store. */
  write(key: string, value: unknown): void;
  /** The person here changed something: all there is now. */
  changed(now: Data): void;
}

interface Page {
  /** What it is drawn from, by key. */
  has: Map<string, unknown>;
  /** What it was handed and did not say it has. */
  told: Array<{ n: number; key: string; value: unknown }>;
}

export class Held implements StoreTap {
  readonly #options: HeldOptions;
  readonly #pages = new Map<string, Page>();
  #now: Data;
  #n = 0;

  /** `pages`: the keys the page in each window, open by now, has of `now`. */
  constructor(
    options: HeldOptions,
    now: Data,
    pages: Iterable<readonly [string, ReadonlySet<string>]> = [],
  ) {
    this.#options = options;
    this.#now = now;
    for (const [window, keys] of pages)
      this.#pages.set(window, { has: new Map([...keys].map((k) => [k, now[k]])), told: [] });
  }

  get now(): Data {
    return this.#now;
  }

  set(window: string, key: string, value: unknown): unknown {
    // The core refuses it, and the page hears that.
    if (sizeOf(value) > VALUE_MOST) return value;
    const page = this.#page(window);
    const { [key]: now } = this.#now;
    const all = now === undefined ? value : merge(page.has.get(key), value, now);
    const next = sizeOf(all) > VALUE_MOST ? value : all;
    // A state still on its way would be drawn over this one.
    const crossed = page.told.some((t) => t.key === key);
    page.told = page.told.filter((t) => t.key !== key);
    page.has.set(key, value);
    const other = now === undefined || !same(next, now);
    this.#now = { ...this.#now, [key]: next };
    this.#tell(key, undefined, crossed ? window : undefined);
    if (other) this.#options.changed(this.#now);
    return next;
  }

  got(window: string, key: string, value: unknown): unknown {
    const { [key]: known } = this.#now;
    const page = this.#page(window);
    page.told = page.told.filter((t) => t.key !== key);
    page.has.set(key, known === undefined ? value : known);
    if (known !== undefined || value === undefined) return known;
    // A key the page did not use before.
    this.#now = { ...this.#now, [key]: value };
    this.#options.changed(this.#now);
    return value;
  }

  seen(window: string, n: number): void {
    const page = this.#pages.get(window);
    const told = page?.told.find((t) => t.n === n);
    if (!page || !told) return;
    page.has.set(told.key, told.value);
    page.told = page.told.filter((t) => t.n > n || t.key !== told.key);
  }

  /** What there is now with a friend's changes in it; `by` is their name. */
  put(now: Data, by: string): void {
    const before = this.#now;
    this.#now = now;
    for (const [key, value] of Object.entries(now)) {
      if (same(before[key], value)) continue;
      this.#options.write(key, value);
      this.#tell(key, by);
    }
  }

  /** Hand the pages what is under `key` where they show something else, and `force` in any case. */
  #tell(key: string, by?: string, force?: string): void {
    const value = this.#now[key];
    for (const [window, page] of this.#pages) {
      if (!page.has.has(key)) continue;
      const last = page.told.findLast((t) => t.key === key) ?? { value: page.has.get(key) };
      if (same(last.value, value) && window !== force) continue;
      this.#n += 1;
      const n = this.#n;
      page.told.push({ n, key, value });
      // Its window closed long ago.
      if (page.told.length > TOLD_MOST) this.#pages.delete(window);
      this.#options.post(window, {
        type: "desk:stored",
        n,
        key,
        value,
        touched: touched(last.value, value),
        ...(by === undefined ? {} : { by }),
      });
    }
  }

  #page(window: string): Page {
    const known = this.#pages.get(window);
    if (known) return known;
    const page: Page = { has: new Map(), told: [] };
    this.#pages.set(window, page);
    return page;
  }
}
