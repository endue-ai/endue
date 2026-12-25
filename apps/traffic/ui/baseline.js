// What is usual for an owner: the networks and countries it reached in the last `endue.traffic.baseline`
// days, kept in the app's store as a summary per owner that every look feeds, so it outlasts the
// journal's hours. An owner is a program, or for runs and terminals the project they work in; a
// baseline younger than a day is still learning.
import { MINUTE } from "./journal-lines.js";

export const DAY = 24 * 60 * MINUTE;
const KEY = "usual";
/** How many owners, and how many values of each kind an owner, are kept: the newest that fit. */
const OWNERS = 400;
const VALUES = 400;
/** How often the summary is written while it changes. */
const SAVE_MS = 60_000;

/** The days a baseline runs to: 14, or what the setting says from 1 to 90. */
export const daysOf = (/** @type {unknown} */ value) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 90 ? Number(value) : 14;

/**
 * Whose usual set a connection's owner reads. A run's is its project's, the folder it works in, as a
 * terminal tab's is; every other kind is a program of its own name, and `system` and `unknown` have
 * one each.
 * @param {import("@endue-ai/owners/types.js").Owner} owner
 * @param {{ runs: Map<string, { cwd?: string }>, tabs: Map<string, { cwd?: string | null }> }} feeds
 */
export function setOf(owner, { runs, tabs }) {
  const project = (/** @type {string | null | undefined} */ cwd) =>
    cwd ? `project ${cwd.replace(/[\\/]+$/, "")}` : undefined;
  if (owner.kind === "run")
    return project(runs.get(owner.runId ?? "")?.cwd) ?? `program ${owner.agent ?? ""}`;
  if (owner.kind === "terminal")
    return project(tabs.get(owner.session ?? "")?.cwd) ?? `terminal ${owner.title ?? ""}`;
  if (owner.kind === "agent") return `program ${owner.program ?? ""}`;
  if (owner.kind === "app") return `program ${owner.name ?? ""}`;
  if (owner.kind === "container") return `program ${owner.image ?? owner.container ?? ""}`;
  if (owner.kind === "shell") return `program ${owner.terminal ?? "shell"}`;
  return owner.kind;
}

/** @typedef {"networks" | "countries"} Kind */
/** @typedef {{ since: number, networks: Map<string, [number, number]>, countries: Map<string, [number, number]> }} Summary */

/**
 * @param {{
 *   bridge: { call(method: string, params: any): Promise<any> },
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 *   days: () => number,
 * }} deps
 */
export function createBaseline({ bridge, clock, days }) {
  /** @type {Map<string, Summary>} */
  let owners = new Map();
  /** @type {Promise<void> | undefined} */
  let loading;
  let [changed, saved] = [false, Number.NEGATIVE_INFINITY];

  const pairs = (/** @type {any} */ value) =>
    new Map(
      Object.entries(value && typeof value === "object" ? value : {}).filter(
        ([, at]) => Array.isArray(at) && at.length === 2 && at.every(Number.isFinite),
      ),
    );

  async function read() {
    const { value } = await bridge.call("store.get", { key: KEY }).catch(() => ({}));
    if (value?.v !== 1 || typeof value.owners !== "object") return;
    for (const [key, one] of Object.entries(value.owners ?? {})) {
      const it = /** @type {any} */ (one);
      if (!Number.isFinite(it?.since) || owners.has(key)) continue;
      owners.set(key, {
        since: it.since,
        networks: pairs(it.networks),
        countries: pairs(it.countries),
      });
    }
  }

  /** What is kept: within the baseline's days, the newest that fit. */
  function pruned() {
    const now = clock.now();
    const span = days() * DAY;
    const newest = (/** @type {Map<string, [number, number]>} */ values) =>
      Object.fromEntries(
        [...values]
          .filter(([, [, last]]) => now - last <= span)
          .sort((a, b) => b[1][1] - a[1][1])
          .slice(0, VALUES),
      );
    const last = (/** @type {Summary} */ one) =>
      Math.max(
        one.since,
        ...[...one.networks.values(), ...one.countries.values()].map(([, at]) => at),
      );
    const kept = [...owners].sort((a, b) => last(b[1]) - last(a[1])).slice(0, OWNERS);
    return Object.fromEntries(
      kept.map(([key, one]) => [
        key,
        { since: one.since, networks: newest(one.networks), countries: newest(one.countries) },
      ]),
    );
  }

  return {
    /** Read what was kept, once. */
    load: () => (loading ??= read()),
    /** Whether an owner's baseline is younger than a day, or has none yet. @param {string} key */
    learning(key) {
      const one = owners.get(key);
      return !one || clock.now() - one.since < DAY;
    },
    /** When an owner was first seen. @param {string} key */
    since: (/** @type {string} */ key) => owners.get(key)?.since,
    /** Whether a network or a country is in an owner's usual set. @param {string} key @param {Kind} kind @param {string} value */
    usual(key, kind, value) {
      const at = owners.get(key)?.[kind].get(value);
      return at !== undefined && clock.now() - at[1] <= days() * DAY;
    },
    /** An owner reached these. @param {string} key @param {{ networks?: string[], countries?: string[] }} reached */
    feed(key, reached) {
      const now = clock.now();
      const one = owners.get(key) ?? { since: now, networks: new Map(), countries: new Map() };
      owners.set(key, one);
      for (const kind of /** @type {Kind[]} */ (["networks", "countries"]))
        for (const value of reached[kind] ?? []) {
          const at = one[kind].get(value);
          // Out of the set again, it starts over.
          const fresh = !at || now - at[1] > days() * DAY;
          one[kind].set(value, [fresh ? now : at[0], now]);
        }
      changed = true;
    },
    /** Write the summary when it changed, at most once a minute unless `now`. */
    async save(now = false) {
      if (!changed || (!now && clock.now() - saved < SAVE_MS)) return;
      [changed, saved] = [false, clock.now()];
      await bridge
        .call("store.set", { key: KEY, value: { v: 1, owners: pruned() } })
        .catch(() => {});
    },
    /** Forget every owner: the journal was cleared. */
    clear() {
      owners = new Map();
      changed = true;
    },
  };
}

/** @typedef {ReturnType<typeof createBaseline>} Baseline */
