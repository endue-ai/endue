// Fleet's page (ADR 0542). The board (view.json) is drawn at start in the hidden overlay and kept
// live, so the count holds while it is closed; desk.fleet.open shows it, Close or Escape put it
// away. Each change of the runs, of the seen marks, of the quiet setting or of the clock is counted,
// and a new count goes to the agent bar (desk.bar.fleet); the runs that entered Needs you are told
// in notices (ADR 0543), and a click on one shows its run. Each card says what its run holds, and
// its detail lists it (ADR 0544).
import { watchChoices } from "./choices.js";
import { wireCommands } from "./commands.js";
import { countOf, modelAt, sameAttention } from "./count.js";
import { createDetail } from "./detail.js";
import { drawFacets } from "./facets.js";
import { createLooking } from "./looking.js";
import { createReminders } from "./remind.js";
import { createTeller } from "./tell.js";
import { createPlayer } from "./tones.js";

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
 *   focusEntry(key: string): void, params: Record<string, unknown> }} BoardElement
 */

/** A minutes setting within its bounds, else its default. @param {unknown} value */
const minutes = (value) =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1440 ? value : 10;

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "messages" | "settings" | "surface" | "universal">} ctx
 * @param {{ doc: Document, view: UniversalView, lib: Lib, clock: Clock,
 *   play?: (tone: string) => void, focused?: () => boolean }} deps `play` plays a tone and
 *   `focused` says whether Fleet's page has the keys; the page's own by default
 */
export async function startFleet(ctx, { doc, view, lib, clock, ...deps }) {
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
  /** @type {BoardElement | undefined} */
  let board;
  const model = () => modelAt(lib, view, data, { now: clock.now(), params: params(), seen });
  const attention = () => countOf(model());
  const time = (/** @type {string} */ iso) =>
    new Date(iso).toLocaleString(doc.documentElement.lang || undefined);
  const focused = deps.focused ?? (() => doc.visibilityState === "visible" && doc.hasFocus());
  /** Whether the run's card is in view on this page, with the keys. @param {string} id */
  const onPage = (id) =>
    focused() &&
    board?.hidden === false &&
    [...(board.shadowRoot?.querySelectorAll(".entry") ?? [])].some(
      (card) => card.getAttribute("data-key") === id,
    );
  const defaultView = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const teller = createTeller({
    bridge: ctx.bridge,
    commands: ctx.commands,
    clock,
    t,
    choices: await watchChoices(ctx.settings),
    looking: createLooking(ctx.commands, onPage),
    play: deps.play ?? createPlayer(defaultView),
    time,
  });
  const recount = () => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    const needs = model();
    if (data) teller.update(needs.needs);
    const now = countOf(needs);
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
    onFacets: () => {
      if (detail.open) detail.label();
    },
  });
  const shown = /** @type {BoardElement} */ (/** @type {unknown} */ (handle.element));
  board = shown;
  const lang = () => doc.documentElement.lang || undefined;
  /** What the run in the detail holds: the facets' rows, whose actions run with the row's item. */
  const holds = (/** @type {Entry} */ run) =>
    drawFacets(doc, view.facets ?? [], handle.facets, run, {
      t,
      act: (action, item) => {
        const args = lib.fillArgs(action.args ?? {}, { ...run, item });
        ctx.commands
          .run(action.command, /** @type {Record<string, unknown>} */ (args))
          .catch(() => {});
      },
      list: (words) => new Intl.ListFormat(lang(), { type: "conjunction" }).format(words),
    });
  const detail = createDetail(byId("detail"), t, { back: () => showBoard(), time, holds });
  const showBoard = () => {
    detail.hide();
    handle.showFacets(null);
    shown.hidden = false;
    shown.focus();
  };
  /** @param {string} [type] */
  const present = (type) => {
    if (type) shown.setAttribute("type", type);
    ctx.surface.show();
    showBoard();
  };
  const hide = () => {
    detail.hide();
    handle.showFacets(null);
    shown.hidden = false;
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
    shown.params = params();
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
    focused: () => shown.activeRow?.entry ?? null,
    move: (step) => shown.moveFocus(step),
    type: (type) => shown.setAttribute("type", type),
    show: present,
    detail: (run) => {
      shown.hidden = true;
      detail.show(run);
      // The run's facets load while its detail shows, as a card's do while in view.
      handle.showFacets([{ key: String(run.id), entry: run }]);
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
  // The desk's click on one of Fleet's notices: an approval's review, else the board at its run; a
  // notice withdrawn, grouped or summed up shows Needs you.
  ctx.commands.on("desk.notify.open", async (/** @type {any} */ args) => {
    const need = teller.opened(args?.notificationId);
    const approval = need?.reason === "approval" ? need.run.approval : undefined;
    if (typeof approval === "string") {
      await ctx.commands.run("endue.permissions.review", { approval }).catch(() => {});
      return { opened: "review" };
    }
    present(need ? undefined : "attention");
    if (need) shown.focusEntry(need.id);
    return { opened: need ? "run" : "board" };
  });
  return {
    handle,
    teller,
    close() {
      if (timer !== undefined) clock.clearTimeout(timer);
      teller.close();
      reminders.close();
      handle.close();
    },
  };
}
