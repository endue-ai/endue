// Fleet's notices (ADR 0543). A run entering Needs you for a reason whose switch is on raises one
// ui.notify, its agent as the title and the reason's sentence as the body, unless the person is
// looking at it. More than three within ten seconds of a burst's first become one that counts them.
// Inside the quiet hours they are held for one summary at their end; an approval may come through.
// A notice is withdrawn when its run leaves Needs you, a waiting run is told once more after the
// reminder's minutes, and a tone the person chose plays once per notice. The runs Fleet first sees
// are where it starts from: a desk that starts says nothing about what already waited.
import { toneFor } from "./choices.js";
import { quietAt, quietEnds } from "./hold.js";
import { clean, noticeOf, REASONS, reasonOf, wordOf } from "./reasons.js";

const NOTIFY = Object.freeze({ permission: "ui:notify" });
/** A burst: the notices raised within ten seconds of its first. */
const BURST = 10_000;
/** How many of a burst are told one by one; the next makes them one notice. */
const ALONE = 3;
const WAITING = new Set(["approval", "answer"]);

/**
 * @typedef {import("./reasons.js").Reason} Reason
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {{ id: string, run: Entry, reason: Reason }} Need
 * @typedef {{ kind: "one", run: string } | { kind: "many", runs: Set<string> }} Told
 * @typedef {{ row: { id: string, entry: Entry }, rule: string }} Kept an entry of Needs you
 * @typedef {{
 *   bridge: Pick<import("@endue-ai/app-sdk").AppBridge, "call">,
 *   commands: { run(id: string, args?: Record<string, unknown>): Promise<unknown> },
 *   clock: import("./remind.js").Clock,
 *   t: import("./reasons.js").Words,
 *   choices(): import("./choices.js").Choices,
 *   looking(run: Entry): Promise<boolean>,
 *   play(tone: string): void,
 *   time(iso: string): string,
 * }} Deps
 */

/** @param {Deps} deps */
export function createTeller(deps) {
  const { bridge, commands, clock, t } = deps;
  /** @type {Map<string, Need> | null} each run in Needs you; null until Fleet has seen them once */
  let inside = null;
  /** @type {Map<string, Told>} the notices standing, by the id ui.notify answered */
  const told = new Map();
  /** @type {Map<string, string>} the notice that tells each run */
  const telling = new Map();
  /** @type {{ at: number, needs: Need[], group: boolean }} */
  let burst = { at: Number.NEGATIVE_INFINITY, needs: [], group: false };
  /** @type {Set<string>} runs held through the quiet hours */
  const held = new Set();
  /** @type {unknown} */
  let quietTimer;
  /** @type {Map<string, unknown>} a waiting run's reminder */
  const reminders = new Map();
  let queue = Promise.resolve();
  const later = (/** @type {() => Promise<void>} */ step) => {
    queue = queue.then(step).catch(() => {});
    return queue;
  };
  const stillIn = (/** @type {Need} */ need) => inside?.get(need.id)?.reason === need.reason;

  /** @param {Record<string, unknown>} notice @returns {Promise<string | null>} */
  const say = async (notice) => {
    const answer = await bridge
      .call("ui.notify", /** @type {any} */ ({ ...notice, scope: NOTIFY }))
      .catch(() => null);
    const id = /** @type {{ notificationId?: unknown } | null} */ (answer)?.notificationId;
    return typeof id === "string" ? id : null;
  };
  const withdraw = (/** @type {string} */ notice) => {
    told.delete(notice);
    void commands.run("desk.notify.dismiss", { id: notice }).catch(() => {});
  };
  /** One tone for some runs: the most pressing reason's that has one. @param {Need[]} needs */
  const sound = (needs) => {
    const choices = deps.choices();
    for (const reason of REASONS) {
      const tone = needs.some((need) => need.reason === reason) && toneFor(choices, reason);
      if (tone) return deps.play(tone);
    }
  };
  /** "claude: approval, codex: finished". @param {Need[]} needs */
  const listOf = (needs) =>
    clean(
      needs
        .map((n) => t("notice.item", { agent: clean(n.run.agent), reason: wordOf(t, n.reason) }))
        .join(", "),
    );
  const showAll = () => ({
    label: t("action.open"),
    command: "desk.fleet.open",
    args: { type: "attention" },
  });

  /** The run's own notice; `again` for the reminder, which sets none. @param {Need} need */
  const one = async (need, silent = false, again = false) => {
    const { id, run, reason } = need;
    const words = noticeOf(t, reason, run, { now: clock.now(), time: deps.time });
    const action =
      reason === "approval"
        ? { label: t("action.review"), command: "desk.fleet.review", args: { run: id } }
        : { label: t("action.open"), command: "desk.fleet.open-run", args: { run: id } };
    const notice = await say({ ...words, action });
    if (!silent) sound([need]);
    if (!notice) return;
    // The run left while the notice was on its way.
    if (!stillIn(need)) return withdraw(notice);
    told.set(notice, { kind: "one", run: id });
    telling.set(id, notice);
    if (!again) remindLater(need);
  };

  /** One notice for many runs, in place of the notices that told them. @param {Need[]} needs */
  const many = async (needs, title, silent = false) => {
    for (const notice of new Set(needs.map((need) => telling.get(need.id))))
      if (notice) withdraw(notice);
    const body = listOf(needs);
    const notice = await say({ title, ...(body ? { body } : {}), action: showAll() });
    if (!silent) sound(needs);
    const left = needs.filter(stillIn);
    if (!notice) return;
    if (left.length === 0) return withdraw(notice);
    told.set(notice, { kind: "many", runs: new Set(left.map((need) => need.id)) });
    for (const need of left) {
      telling.set(need.id, notice);
      remindLater(need);
    }
  };

  /** Runs that entered together, after the switches, the quiet hours and a look. @param {Need[]} needs */
  const tell = async (needs) => {
    const choices = deps.choices();
    const now = clock.now();
    const quiet = choices.quiet !== null && quietAt(choices.quiet, now);
    /** @type {Need[]} */
    const said = [];
    for (const need of needs) {
      if (!stillIn(need) || !choices.on[need.reason] || short(need, choices.after)) continue;
      if (quiet && !(need.reason === "approval" && choices.approvals)) hold(need);
      else if (!(await deps.looking(need.run).catch(() => false)) && stillIn(need)) said.push(need);
    }
    if (said.length === 0) return;
    if (clock.now() - burst.at >= BURST) burst = { at: clock.now(), needs: [], group: false };
    burst.needs = [...burst.needs.filter(stillIn), ...said];
    if (burst.needs.length <= ALONE) {
      for (const need of said) await one(need, quiet);
      return;
    }
    const count = burst.needs.length;
    const again = burst.group;
    burst.group = true;
    await many(burst.needs, t("notice.many", { count }), quiet || again);
  };

  /** A finished run shorter than `after` seconds is not told. @param {Need} need @param {number} after */
  const short = ({ run, reason }, after) => {
    if (reason !== "done") return false;
    const ran = Date.parse(String(run.end)) - Date.parse(String(run.start));
    return Number.isFinite(ran) && ran < after * 1000;
  };

  /** @param {Need} need */
  const hold = (need) => {
    held.add(need.id);
    if (quietTimer !== undefined) return;
    const hours = deps.choices().quiet;
    if (!hours) return;
    const now = clock.now();
    quietTimer = clock.setTimeout(() => void later(sumUp), quietEnds(hours, now) - now);
  };
  /** The end of the quiet hours: one notice for what still waits. */
  const sumUp = async () => {
    quietTimer = undefined;
    const hours = deps.choices().quiet;
    if (hours && quietAt(hours, clock.now())) {
      const now = clock.now();
      quietTimer = clock.setTimeout(() => void later(sumUp), quietEnds(hours, now) - now);
      return;
    }
    const needs = [...held].flatMap((id) => {
      const need = inside?.get(id);
      return need ? [need] : [];
    });
    held.clear();
    if (needs.length === 1) await one(/** @type {Need} */ (needs[0]));
    else if (needs.length > 1) await many(needs, t("notice.held", { count: needs.length }));
  };

  /** Tell a waiting run once more after the reminder's minutes. @param {Need} need */
  const remindLater = (need) => {
    const minutes = deps.choices().remind;
    if (!WAITING.has(need.reason) || minutes <= 0 || reminders.has(need.id)) return;
    const timer = clock.setTimeout(() => {
      reminders.set(need.id, null);
      void later(() => remind(need));
    }, minutes * 60_000);
    reminders.set(need.id, timer);
  };
  /** @param {Need} need */
  const remind = async (need) => {
    const now = inside?.get(need.id);
    if (!now || now.reason !== need.reason) return;
    const choices = deps.choices();
    if (!choices.on[now.reason]) return;
    const quiet = choices.quiet !== null && quietAt(choices.quiet, clock.now());
    if (quiet && !(now.reason === "approval" && choices.approvals)) return hold(now);
    if (await deps.looking(now.run).catch(() => false)) return;
    unhook(now.id);
    await one(now, quiet, true);
  };

  /** Take a run off the notice that tells it, and withdraw that once it tells nobody. */
  const unhook = (/** @type {string} */ id) => {
    const notice = telling.get(id);
    telling.delete(id);
    const record = notice ? told.get(notice) : undefined;
    if (!notice || !record) return;
    if (record.kind === "many") {
      record.runs.delete(id);
      if (record.runs.size > 0) return;
    }
    withdraw(notice);
  };
  const leave = (/** @type {string} */ id) => {
    held.delete(id);
    const timer = reminders.get(id);
    if (timer) clock.clearTimeout(timer);
    reminders.delete(id);
    unhook(id);
  };

  return {
    /**
     * Needs you as it is now: who entered, who left.
     * @param {readonly Kept[]} kept
     */
    update(kept) {
      /** @type {Map<string, Need>} */
      const now = new Map();
      for (const { row, rule } of kept) {
        const reason = reasonOf(row.entry, rule);
        if (reason) now.set(row.id, { id: row.id, run: row.entry, reason });
      }
      const before = inside;
      inside = now;
      if (!before) return;
      for (const [id, was] of before) if (now.get(id)?.reason !== was.reason) leave(id);
      const entered = [...now.values()].filter(
        (need) => before.get(need.id)?.reason !== need.reason,
      );
      if (entered.length > 0) void later(() => tell(entered));
    },
    /**
     * What a notice the person opened is about: a run still in Needs you, or null for any other.
     * @param {unknown} notificationId
     * @returns {Need | null}
     */
    opened(notificationId) {
      const record = typeof notificationId === "string" ? told.get(notificationId) : undefined;
      return record?.kind === "one" ? (inside?.get(record.run) ?? null) : null;
    },
    /** Resolves once what is under way has been told. */
    settled: () => queue,
    close() {
      if (quietTimer !== undefined) clock.clearTimeout(quietTimer);
      for (const timer of reminders.values()) if (timer) clock.clearTimeout(timer);
      reminders.clear();
    },
  };
}
