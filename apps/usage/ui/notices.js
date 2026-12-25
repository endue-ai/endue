// The notices (#866): after each change event, what the limits have to tell (told.js) goes out as
// one ui.notify in sentences from the catalogs, ending with the account that has the most room among
// the programs that can run here. Reminders the person set on a stopped run are told at the first
// change at or after its reset. What was told is kept in the app's store, written only when
// something was told or a reminder changed. No timer: nothing happens without a change event.
import { roomOf } from "./room.js";
import { newsOf, thresholdsOf } from "./told.js";

const NOTIFY = Object.freeze({ permission: "ui:notify" });
const QUARTER = 15 * 60_000;
export const NOTICE_SETTINGS = /** @type {const} */ ({
  on: "endue.usage.notices",
  warnAt: "endue.usage.warn-at",
  warnAhead: "endue.usage.warn-ahead",
  detail: "endue.usage.notice-detail",
  reset: "endue.usage.notice-reset",
});

/**
 * @typedef {import("./told.js").Item} Item
 * @typedef {import("./told.js").Told} Told
 * @typedef {import("./app.js").AccountLimits} AccountLimits
 * @typedef {import("./app.js").Account} Account
 * @typedef {{ agent: string, window?: string, resetsAt: string }} Reminder
 */

/**
 * @param {{
 *   say: import("./words.js").Words,
 *   bridge: { call(method: string, params: object): Promise<any> },
 *   settings: { get(key: string): Promise<unknown>, onChange(fn: (s: { key: string, value: unknown }) => void): () => void },
 *   source: import("./source.js").Source,
 *   clock: { now(): number },
 * }} deps
 */
export function createNotices({ say, bridge, settings, source, clock }) {
  const { t } = say;
  const rules = { on: true, warnAt: [80, 95], warnAhead: 30, detail: false, reset: false };
  /** @type {Told} */
  let told = {};
  /** @type {Record<string, Reminder>} */
  let reminders = {};

  /** @param {string} key @param {unknown} value */
  function apply(key, value) {
    if (key === NOTICE_SETTINGS.on) rules.on = value !== false;
    if (key === NOTICE_SETTINGS.warnAt) rules.warnAt = thresholdsOf(value);
    if (key === NOTICE_SETTINGS.warnAhead)
      rules.warnAhead = typeof value === "number" && value >= 0 ? Math.floor(value) : 30;
    if (key === NOTICE_SETTINGS.detail) rules.detail = value === true;
    if (key === NOTICE_SETTINGS.reset) rules.reset = value === true;
  }
  const off = settings.onChange((setting) => apply(setting.key, setting.value));

  /** An account as a notice names it: "Codex (work)". @param {string} agent @param {string} id @param {Account[]} accounts */
  const named = (agent, id, accounts) =>
    t("account.named", {
      program: say.program(agent),
      label: accounts.find((one) => one.id === id)?.label ?? id,
    });

  /** The sentence on the account with the most room, or that none has. */
  async function room(
    /** @type {AccountLimits[]} */ limits,
    /** @type {Item[]} */ items,
    /** @type {Account[]} */ accounts,
    /** @type {number} */ now,
  ) {
    const listed = await source.agents().catch(() => []);
    const can = new Set(listed.filter((one) => one.canRun).map((one) => one.id));
    const noticed = new Set(items.map((item) => item.account));
    const [best] = roomOf(
      limits.filter((one) => can.has(one.agent) && !noticed.has(one.account)),
      now,
    ).sort((a, b) => (a.gauge.percent ?? 0) - (b.gauge.percent ?? 0));
    if (!best) return t("room.none");
    const account = named(best.agent, best.account, accounts);
    const percent = say.percent(best.gauge.percent ?? 0);
    const reset = best.gauge.reset;
    if (reset === undefined) return t("room.noReset", { account, percent });
    return new Date(reset).toDateString() === new Date(now).toDateString()
      ? t("room.today", { account, percent, time: say.time(reset) })
      : t("room.later", { account, percent, day: say.weekday(reset) });
  }

  /** The session that used the most in the last half hour, when the person asked for it. */
  async function detail(/** @type {string} */ account, /** @type {number} */ now) {
    // desk.agents.usage asks for quarter hours: the ones that hold the last 30 minutes.
    const from = Math.floor((now - 2 * QUARTER) / QUARTER) * QUARTER;
    const to = Math.max(from + QUARTER, Math.ceil(now / QUARTER) * QUARTER);
    const span = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
    const answer = await source
      .usage({ ...span, groupBy: "session", account })
      .catch(() => undefined);
    const total = (/** @type {any} */ row) =>
      row.input + row.output + row.cacheRead + row.cacheWrite;
    const [top] = [...(answer?.rows ?? [])].sort((a, b) => total(b) - total(a));
    if (!top) return "";
    return t("notice.detail", {
      title: top.title || t("session.untitled"),
      folder: top.project ?? "",
    });
  }

  /** One item as a sentence in a list. @param {Item} item @param {Account[]} accounts */
  function line(item, accounts) {
    const account = named(item.agent, item.account, accounts);
    const window = say.window(item.gauge);
    if (item.kind === "reset") return t("line.reset", { account, window });
    if (item.kind === "ahead" && item.gauge.forecast?.state === "reached")
      return t("line.ahead", { account, window, time: say.time(item.gauge.forecast.at) });
    return t("line.threshold", { account, window, percent: say.percent(item.gauge.percent ?? 0) });
  }

  /** One item as a title and a body. @param {Item} item @param {Account[]} accounts @param {number} now */
  function single(item, accounts, now) {
    const account = named(item.agent, item.account, accounts);
    const window = say.window(item.gauge);
    const reset = item.gauge.reset;
    if (item.kind === "reset")
      return { title: t("notice.reset", { account, window }), body: t("notice.resetBody") };
    if (item.kind === "ahead" && item.gauge.forecast?.state === "reached") {
      const at = item.gauge.forecast.at;
      return {
        title: t("notice.ahead", { account, window, time: say.time(at) }),
        body: t("notice.aheadBody", {
          before: say.length((reset ?? at) - at),
          when: say.when(reset ?? at, now),
        }),
      };
    }
    return {
      title: t("notice.threshold", {
        account,
        window,
        percent: say.percent(item.gauge.percent ?? 0),
      }),
      body: reset === undefined ? "" : t("notice.resets", { when: say.when(reset, now) }),
    };
  }

  /** Tell `items` in one notice. @param {Item[]} items @param {AccountLimits[]} limits @param {Account[]} accounts @param {number} now */
  async function tell(items, limits, accounts, now) {
    const [first] = items;
    if (!first) return;
    const resets = items.every((item) => item.kind === "reset");
    const said =
      items.length === 1
        ? single(first, accounts, now)
        : {
            title: resets
              ? t("notice.manyReset", { count: items.length })
              : t("notice.many", { count: items.length }),
            body: items.map((item) => line(item, accounts)).join(" "),
          };
    const parts = [said.body];
    if (!resets) parts.push(await room(limits, items, accounts, now));
    if (!resets && rules.detail) parts.push(await detail(first.account, now));
    const body = parts.filter(Boolean).join(" ");
    await bridge.call("ui.notify", {
      title: said.title,
      ...(body ? { body } : {}),
      level: resets ? "info" : "warning",
      scope: NOTIFY,
    });
  }

  /** Tell the reminders whose reset has come. @param {number} now */
  async function remind(now) {
    const due = Object.entries(reminders).filter(([, one]) => Date.parse(one.resetsAt) <= now);
    const [first] = due;
    if (!first) return false;
    for (const [id] of due) delete reminders[id];
    const title =
      due.length === 1
        ? t("notice.remind", { program: say.program(first[1].agent) })
        : t("notice.remindMany", { count: due.length });
    await bridge.call("ui.notify", {
      title,
      body: t("notice.remindBody"),
      level: "info",
      scope: NOTIFY,
    });
    return true;
  }

  const keep = () =>
    bridge.call("store.set", { key: "notices", value: { told, reminders } }).catch(() => {});

  return {
    /** Read the settings and what was told before. */
    async start() {
      await Promise.all(
        Object.values(NOTICE_SETTINGS).map(async (key) =>
          apply(key, await settings.get(key).catch(() => undefined)),
        ),
      );
      const kept = await bridge.call("store.get", { key: "notices" }).catch(() => undefined);
      told = kept?.value?.told ?? {};
      reminders = kept?.value?.reminders ?? {};
    },
    /**
     * What the change has to tell, told.
     * @param {{ limits: Map<string, AccountLimits>, accounts: Account[] }} state
     */
    async check(state) {
      const now = clock.now();
      const limits = [...state.limits.values()];
      let wrote = false;
      if (rules.on) {
        const news = newsOf(told, limits, now, rules);
        told = news.told;
        if (news.items.length > 0) {
          await tell(news.items, limits, state.accounts, now).catch(() => {});
          wrote = true;
        }
      }
      if (await remind(now).catch(() => false)) wrote = true;
      if (wrote) await keep();
    },
    /** Whether a reminder is set on the run. @param {string} runId */
    reminding: (runId) => runId in reminders,
    /** Set or take back a reminder on a stopped run. @param {string} runId @param {Reminder | undefined} reminder */
    async mark(runId, reminder) {
      if (reminder) reminders[runId] = reminder;
      else delete reminders[runId];
      await keep();
    },
    close: () => off?.(),
  };
}
