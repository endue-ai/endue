// "Remind me at the reset" (ADR 0542): the run and the time its account's limit resets, kept in the
// app's store, and one notice at that time. Every other notice about runs is issue 872's.

const KEY = "reminders";
const NOTIFY = { permission: "ui:notify" };
/** The longest a timer waits in one go; a later reset is waited for in steps. */
const STEP = 2 ** 31 - 1;

/**
 * @typedef {{ run: string, at: string, agent: string, title: string }} Reminder
 * @typedef {{ now(): number, setTimeout(fn: () => void, ms: number): unknown,
 *   clearTimeout(id: unknown): void }} Clock
 * @typedef {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} Bridge
 */

/**
 * @param {Bridge} bridge
 * @param {Clock} clock
 * @param {(reminder: Reminder) => { title: string, body?: string, open: string }} words the
 *   notice's words, and its button's that opens the run
 */
export function createReminders(bridge, clock, words) {
  /** @type {Reminder[]} */
  let kept = [];
  /** @type {unknown} */
  let timer;
  const save = () => bridge.call("store.set", { key: KEY, value: kept }).catch(() => {});
  const arm = () => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    const next = kept.map((r) => Date.parse(r.at)).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    timer = clock.setTimeout(ring, Math.min(STEP, Math.max(0, next - clock.now())));
  };
  const ring = () => {
    timer = undefined;
    const now = clock.now();
    const due = kept.filter((r) => Date.parse(r.at) <= now);
    kept = kept.filter((r) => Date.parse(r.at) > now);
    for (const reminder of due) {
      const { title, body, open } = words(reminder);
      const action = { label: open, command: "desk.fleet.open-run", args: { run: reminder.run } };
      void bridge
        .call("ui.notify", { title, ...(body ? { body } : {}), action, scope: NOTIFY })
        .catch(() => {});
    }
    if (due.length > 0) void save();
    arm();
  };
  return {
    /** Read what was kept, and ring what came due while the page was away. */
    async load() {
      const answer = await bridge.call("store.get", { key: KEY }).catch(() => undefined);
      const value = answer?.value;
      kept = Array.isArray(value) ? value.filter((r) => typeof r?.run === "string") : [];
      arm();
      if (kept.some((r) => Date.parse(r.at) <= clock.now())) ring();
    },
    /** @param {Reminder} reminder */
    async add(reminder) {
      if (Number.isNaN(Date.parse(reminder.at))) throw new Error("This run has no reset time");
      kept = [...kept.filter((r) => r.run !== reminder.run), reminder];
      await save();
      arm();
    },
    all: () => [...kept],
    close() {
      if (timer !== undefined) clock.clearTimeout(timer);
    },
  };
}
