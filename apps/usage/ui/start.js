// Usage on the desk's context: which page this is (the main window or the strip), what it reads,
// what it draws and when, its commands and its settings. It listens for the two change events and
// runs no timer against the core; the countdowns redraw on the clock while the window shows. Each
// change event, shown or not, is checked for notices (notices.js); out of sight only the limits are
// read for it, and the rest once the window shows again.
import { createUsage } from "./app.js";
import { boardOf } from "./board.js";
import { createCommands } from "./commands.js";
import { tableOf } from "./money.js";
import { createCountdown, createMotion } from "./motion.js";
import { createNotices } from "./notices.js";
import { createReporter } from "./reporter.js";
import { createSource } from "./source.js";
import { createStopped } from "./stopped.js";
import { createStrip, isStrip } from "./strip.js";
import { createStripView } from "./strip-view.js";
import { mountTip } from "./tip.js";
import { createView } from "./view.js";
import { createHistory } from "./view-history.js";
import { createWords } from "./words.js";

export const APP = "endue.usage";
const SETTINGS = {
  money: "endue.usage.money",
  prices: "endue.usage.prices",
  strip: "endue.usage.strip",
};

/**
 * @typedef {import("./motion.js").Clock} Clock
 * @typedef {{
 *   doc: Document, clock: Clock, frames: import("./motion.js").Frames,
 *   channel: import("./strip.js").Channel, prices: () => Promise<unknown>,
 *   page?: { hidden(): boolean, onChange(fn: () => void): () => void },
 * }} Host
 */

/** The page's fixed words. @param {Document} doc @param {(id: string) => string} t */
export function label(doc, t) {
  for (const node of doc.querySelectorAll("[data-t]"))
    node.textContent = t(node.getAttribute("data-t") ?? "");
  for (const node of doc.querySelectorAll("[data-label]"))
    node.setAttribute("aria-label", t(node.getAttribute("data-label") ?? ""));
}

/** The browser's page, which the desk tells when its window is out of sight. @param {Document} doc */
const pageOf = (doc) => ({
  hidden: () => doc.visibilityState === "hidden",
  onChange(/** @type {() => void} */ fn) {
    doc.addEventListener("visibilitychange", fn);
    return () => doc.removeEventListener("visibilitychange", fn);
  },
});

/** The theme's base motion in milliseconds; 0 under reduced motion. @param {any} ctx @param {Document} doc */
function motionMs(ctx, doc) {
  const theme = ctx.theme?.get?.();
  if (theme?.reducedMotion) return 0;
  const value = String(
    theme?.variables?.["--desk-motion-base"] ??
      doc.defaultView
        ?.getComputedStyle(doc.documentElement)
        .getPropertyValue("--desk-motion-base") ??
      "",
  ).trim();
  const ms = Number.parseFloat(value);
  if (!Number.isFinite(ms)) return 0;
  return value.endsWith("ms") || !value.endsWith("s") ? ms : ms * 1000;
}

/** @param {any} ctx the SDK's context @param {Host} host */
export async function startUsage(ctx, host) {
  const { doc, clock } = host;
  const page = host.page ?? pageOf(doc);
  const say = createWords(ctx.messages);
  const { t } = say;
  label(doc, t);
  const offLanguage = ctx.messages.onChange?.(() => label(doc, t));
  /** @type {() => void} */
  let changed = () => {};
  const source = createSource(ctx, {
    reason: t("permission.reason"),
    onChange: (kind) => changed(kind),
  });
  const strip = await isStrip({ appId: APP, instance: ctx.instance, channel: host.channel, clock });
  // The strip's page answers no command: the main page does.
  const commands = createCommands({ source, clock });
  if (!strip) for (const [id, answer] of Object.entries(commands)) ctx.commands.on(id, answer);

  /** @type {ReturnType<typeof boardOf>} */
  let board = [];
  const motion = createMotion({ clock, frames: host.frames, ms: () => motionMs(ctx, doc) });
  const tip = mountTip(doc, /** @type {HTMLElement} */ (doc.getElementById("tip")));
  let money = false;
  /** @type {unknown} */
  let person;
  /** @type {unknown} */
  let shipped;
  const tokensTip = () => t("source.tokens", { time: say.time(usage.state.readAt || clock.now()) });

  const main = /** @type {HTMLElement} */ (doc.getElementById("main"));
  const state = /** @type {HTMLElement} */ (doc.getElementById("state"));
  const stripBox = /** @type {HTMLElement} */ (doc.getElementById("strip"));
  const counting = /** @type {HTMLElement} */ (doc.getElementById("counting"));
  const reporter = createReporter(doc, {
    say,
    run: source.run,
    plans: () => usage.plans(),
    draw: () => draw(),
  });
  const view = strip
    ? undefined
    : createView(doc, { say, motion, pick: (id) => usage.pick(id), card: reporter.card });
  const history = strip
    ? undefined
    : createHistory(doc, {
        say,
        motion,
        choose: (name) => void usage.choose(name),
        group: (by) => void usage.group(by),
      });
  const stripView = strip
    ? createStripView(doc, /** @type {HTMLElement} */ (stripBox.querySelector("ul")), { say })
    : undefined;
  // Only the main page tells: the strip's page is the same app in a further window.
  const notices = strip
    ? undefined
    : createNotices({ say, bridge: ctx.bridge, settings: ctx.settings, source, clock });
  const stopped = notices
    ? createStopped(doc, {
        say,
        reminding: notices.reminding,
        async mark(run, reset) {
          await notices.mark(
            run.runId,
            reset === undefined
              ? undefined
              : {
                  agent: run.agent,
                  ...(run.limit?.window ? { window: run.limit.window } : {}),
                  resetsAt: new Date(reset).toISOString(),
                },
          );
          draw();
        },
      })
    : undefined;
  let dirty = false;

  /** The page's state as sentences, or nothing when it shows its content. */
  function drawState() {
    const status = usage.state.status;
    const content = status === "ready";
    main.hidden = !content || strip;
    stripBox.hidden = !content || !strip;
    state.hidden = content;
    if (content) return;
    const [title, body, ask] = [
      state.querySelector(".desk-empty-title"),
      state.querySelector(".body"),
      state.querySelector("button"),
    ];
    if (title) title.textContent = t(`state.${status}.title`);
    if (body) body.textContent = t(`state.${status}.body`);
    if (ask) ask.hidden = status !== "denied" && status !== "failed";
  }

  function drawCounting() {
    const usage$ = usage.state.usage;
    counting.hidden = !usage$ || usage$.complete;
    if (!usage$ || usage$.complete) return;
    const through = usage$.countedThrough ? Date.parse(usage$.countedThrough) : undefined;
    counting.textContent = through
      ? t("counting.through", { day: say.day(through), time: say.time(through) })
      : t("counting.start");
  }

  function draw() {
    drawState();
    if (usage.state.status !== "ready") return countdown.plan();
    const now = clock.now();
    board = boardOf(usage.state, now);
    if (stripView) stripView.draw(board);
    else {
      drawCounting();
      view?.draw(usage.state, board, tokensTip());
      stopped?.draw(usage.state.runs, [...usage.state.limits.values()], now);
      const table = money ? tableOf(shipped, person) : undefined;
      history?.draw(usage.state, { money: table, tip: tokensTip() }, usage.span());
    }
    countdown.plan();
  }

  const usage = createUsage({ source, clock, onUpdate: draw });
  const countdown = createCountdown({
    clock,
    page,
    resets: () => (stripView ? stripView.resets() : (view?.resets() ?? [])),
    paint() {
      const now = clock.now();
      // A reset that passed turns its window to "waiting for the next report": draw it all again.
      if ((stripView?.resets() ?? view?.resets() ?? []).some((at) => at <= now)) return draw();
      stripView?.tick(now);
      view?.tick(now);
    },
  });

  changed = (/** @type {"usage" | "limits"} */ kind) => {
    const hidden = page.hidden();
    if (hidden) dirty = true;
    const read = hidden && kind === "usage" ? Promise.resolve() : usage.refresh(kind);
    void read.then(() => notices?.check(usage.state));
  };
  const offPage = page.onChange(() => {
    if (!page.hidden() && dirty) {
      dirty = false;
      void usage.refresh("all");
    }
  });

  const rows = () => Math.max(1, usage.state.accounts.length);
  const stripWindow = strip
    ? undefined
    : createStrip({
        appId: APP,
        run: (id, args) => ctx.commands.run(id, args),
        channel: host.channel,
        kept: {
          get: () => /** @type {{ strip?: string } | undefined} */ (ctx.state.get())?.strip,
          set: (key) => ctx.state.set({ strip: key }),
        },
      });
  if (stripWindow) ctx.commands.on("endue.usage.show-strip", () => stripWindow.toggle(rows()));
  doc
    .getElementById("strip-toggle")
    ?.addEventListener("click", () => void stripWindow?.toggle(rows()));
  state.querySelector("button")?.addEventListener("click", () => {
    source.again();
    void usage.refresh("all").then(() => source.listen().catch(() => {}));
  });

  const settings = async () => {
    [money, person] = await Promise.all([
      ctx.settings.get(SETTINGS.money).catch(() => false),
      ctx.settings.get(SETTINGS.prices).catch(() => undefined),
    ]);
    money = money === true;
  };
  const offSettings = ctx.settings.onChange(
    async (/** @type {{ key: string, value: unknown }} */ setting) => {
      if (setting.key === SETTINGS.money || setting.key === SETTINGS.prices) {
        await settings();
        draw();
      }
      if (setting.key === SETTINGS.strip && stripWindow)
        await (setting.value === true ? stripWindow.show(rows()) : stripWindow.hide()).catch(
          () => {},
        );
    },
  );

  await Promise.all([
    settings(),
    host
      .prices()
      .then((table) => (shipped = table))
      .catch(() => undefined),
  ]);
  await notices?.start();
  await usage.refresh("all");
  // What changed while the app was not mounted is told now.
  await notices?.check(usage.state);
  await source.listen().catch(() => {});
  if (stripWindow && (await ctx.settings.get(SETTINGS.strip).catch(() => false)) === true)
    await stripWindow.show(rows()).catch(() => {});

  return {
    usage,
    commands,
    strip,
    table: history?.table,
    close() {
      countdown.close();
      motion.stop();
      tip.close();
      source.close();
      notices?.close();
      offPage();
      offSettings?.();
      offLanguage?.();
    },
  };
}
