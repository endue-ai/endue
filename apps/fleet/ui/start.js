// Fleet's page (ADR 0542). The board (view.json) is drawn at start in the hidden overlay and kept
// live, so the count holds while it is closed; desk.fleet.open shows it, Close or Escape put it
// away. Each change of the runs, of the seen marks, of the quiet setting or of the clock is counted,
// and a new count goes to the agent bar (desk.bar.fleet).
import { wireCommands } from "./commands.js";
import { attentionAt, sameAttention } from "./count.js";
import { createDetail } from "./detail.js";
import { createReminders } from "./remind.js";

/** The agent bar's command that hears the count; a desk without the bar has none. */
export const BAR = "desk.bar.fleet";
const QUIET = "quiet-after";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").UniversalView} UniversalView
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {import("./remind.js").Clock} Clock
 * @typedef {import("./count.js").Lib} Lib
 * @typedef {HTMLElement & { activeRow: { entry: Entry } | null, moveFocus(step: 1 | -1): void,
 *   params: Record<string, unknown> }} BoardElement
 */

/** A minutes setting within its bounds, else its default. @param {unknown} value */
const minutes = (value) =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1440 ? value : 10;

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "messages" | "settings" | "surface" | "universal">} ctx
 * @param {{ doc: Document, view: UniversalView, lib: Lib, clock: Clock }} deps
 */
export async function startFleet(ctx, { doc, view, lib, clock }) {
  const { t } = ctx.messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const root = byId("root");
  const close = byId("close");
  // Runs that ended before Fleet first ran count as seen: its first day is not a wall of cards.
  const kept = await ctx.bridge.call("store.get", { key: "since" }).catch(() => undefined);
  const since = typeof kept?.value === "string" ? kept.value : new Date(clock.now()).toISOString();
  if (kept?.value === undefined)
    await ctx.bridge.call("store.set", { key: "since", value: since }).catch(() => {});
  let quiet = minutes(await ctx.settings.get(QUIET).catch(() => undefined));
  const params = () => ({ quiet, since });
  /** @type {import("@endue-ai/bridge").UniversalData | null} */
  let data = null;
  /** @type {ReadonlySet<string>} */
  let seen = new Set();
  /** @type {import("./count.js").Attention | null} */
  let told = null;
  /** @type {unknown} */
  let timer;
  const attention = () =>
    attentionAt(lib, view, data, { now: clock.now(), params: params(), seen });
  const recount = () => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    const now = attention();
    if (now.changesAt)
      timer = clock.setTimeout(recount, Math.max(0, Date.parse(now.changesAt) - clock.now()));
    if (sameAttention(told, now)) return;
    told = now;
    ctx.commands.run(BAR, now).catch(() => {});
  };
  const handle = ctx.universal.open(byId("board"), view, {
    params: params(),
    onData: (drawn, marks) => {
      data = drawn;
      seen = marks;
      recount();
    },
  });
  const board = /** @type {BoardElement} */ (/** @type {unknown} */ (handle.element));
  const time = (/** @type {string} */ iso) =>
    new Date(iso).toLocaleString(doc.documentElement.lang || undefined);
  const detail = createDetail(byId("detail"), t, { back: () => showBoard(), time });
  const showBoard = () => {
    detail.hide();
    board.hidden = false;
    board.focus();
  };
  const hide = () => {
    detail.hide();
    board.hidden = false;
    ctx.surface.hide();
  };
  const reminders = createReminders(ctx.bridge, clock, (r) => ({
    title: t("remind.title", { agent: r.agent }),
    body: t("remind.body", { title: r.title }),
    open: t("action.open"),
  }));
  await reminders.load();
  close.addEventListener("click", hide);
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (detail.open) showBoard();
    else hide();
  });
  ctx.settings.onChange(({ key, value }) => {
    if (key !== QUIET) return;
    quiet = minutes(value);
    board.params = params();
    recount();
  });
  const label = () => {
    root.setAttribute("aria-label", t("title"));
    doc.title = t("title");
    const word = close.querySelector("span");
    if (word) word.textContent = t("close");
    detail.label();
  };
  label();
  ctx.messages.onChange(label);
  wireCommands(ctx.commands, {
    entries: () => handle.data?.entries ?? [],
    focused: () => board.activeRow?.entry ?? null,
    move: (step) => board.moveFocus(step),
    type: (type) => board.setAttribute("type", type),
    show: (type) => {
      if (type) board.setAttribute("type", type);
      ctx.surface.show();
      showBoard();
    },
    detail: (run) => {
      board.hidden = true;
      detail.show(run);
      ctx.surface.show();
    },
    seen: (id) => handle.markSeen(id),
    attention,
    remind: async (run) =>
      reminders.add({
        run: String(run.id),
        at: String(run.resumesAt ?? ""),
        agent: String(run.agent ?? ""),
        title: String(run.title ?? ""),
      }),
  });
  return {
    handle,
    close() {
      if (timer !== undefined) clock.clearTimeout(timer);
      reminders.close();
      handle.close();
    },
  };
}
