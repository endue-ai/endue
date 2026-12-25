// The page's sidebar and its gauges: the accounts by program, each with its tightest window's share
// and its status as a sentence, then every account's limit windows as rings with their countdown, burn
// rate and forecast.
// Every number can be reached by Tab and says where it comes from. The page's other states are
// sentences too.
import { byProgram } from "./board.js";
import { programColour, ring } from "./charts.js";
import { el, empty, number } from "./dom.js";

/**
 * @typedef {import("./board.js").Board} Board
 * @typedef {import("./pace.js").Gauge} Gauge
 * @typedef {import("./words.js").Words} Words
 */

/** A program's letters on its chart colour. @param {Document} doc @param {Words} say @param {string} agent */
export function mark(doc, say, agent) {
  const node = el(doc, "span", { class: "mark", title: say.program(agent) }, say.mark(agent));
  node.style.setProperty("--mark", programColour(agent));
  return node;
}

/**
 * @param {Document} doc
 * @param {{
 *   say: Words,
 *   motion: ReturnType<typeof import("./motion.js").createMotion>,
 *   pick: (account: string | undefined) => void,
 *   card: (board: Board) => Node | undefined,
 * }} deps `card` is the reporter's card for an account, where it is offered
 */
export function createView(doc, { say, motion, pick, card }) {
  const { t } = say;
  const accounts = /** @type {HTMLElement} */ (doc.getElementById("accounts"));
  const limits = /** @type {HTMLElement} */ (doc.getElementById("limits"));
  /** The countdowns shown, to draw again. @type {Array<{ node: Element, group: Element, gauge: Gauge }>} */
  let countdowns = [];
  /** The account items whose status counts down too. @type {Array<{ node: Element, one: Board }>} */
  let lines = [];

  /** What an account's row says of it. @param {Board} one */
  function status(one) {
    const top = one.tightest;
    if (top?.left !== undefined)
      return t("status.tightest", {
        window: say.window(top),
        percent: say.percent(top.percent ?? 0),
        left: say.length(top.left, true),
      });
    if (top)
      return t("status.used", { window: say.window(top), percent: say.percent(top.percent ?? 0) });
    if (one.gauges.length > 0) return t("stale.reset");
    return one.capability.limits ? t("status.notYet") : t("status.noLimits");
  }

  /** What an account's item shows beside its name: its tightest window's share. @param {Board} one */
  function share(one) {
    const percent = one.tightest?.percent;
    return percent === undefined ? undefined : say.percent(percent);
  }

  /**
   * The accounts as the page's sidebar: all of them first, then each program's accounts under its
   * name. An item is the account's name and its tightest window's share; its status in full is its
   * tooltip, and its description for a screen reader.
   * @param {Board[]} board @param {string | undefined} picked
   */
  function drawAccounts(board, picked) {
    const item = (
      /** @type {string | undefined} */ id,
      /** @type {string} */ name,
      /** @type {Board | undefined} */ one,
    ) => {
      const meta = one && share(one);
      const node = el(
        doc,
        "button",
        {
          ...{ type: "button", class: "desk-nav-item pick" },
          "aria-current": picked === id ? "page" : undefined,
          ...{ "data-key": `pick:${id ?? ""}`, "data-tip": one && status(one) },
        },
        el(doc, "span", { class: "name" }, name),
        meta ? el(doc, "span", { class: "desk-nav-meta" }, meta) : undefined,
      );
      if (one?.tightest?.reset !== undefined) lines.push({ node, one });
      node.addEventListener("click", () => pick(id));
      return node;
    };
    const all = el(doc, "nav", { class: "desk-nav", "aria-label": t("accounts.label") });
    all.append(item(undefined, t("accounts.all"), undefined));
    const programs = byProgram(board).map(({ agent, accounts: mine }) =>
      el(
        doc,
        "nav",
        { class: "desk-nav", "aria-labelledby": `program-${agent}` },
        el(
          doc,
          "h2",
          { class: "desk-nav-title", id: `program-${agent}` },
          mark(doc, say, agent),
          say.program(agent),
        ),
        ...mine.map((one) => item(one.id, one.label, one)),
      ),
    );
    accounts.replaceChildren(all, ...programs);
  }

  /** One window's ring and what it says. @param {Board} one @param {Gauge} gauge */
  function drawGauge(one, gauge) {
    const key = `${one.id}:${gauge.id}`;
    const dial = ring(doc, { agent: one.agent, tick: gauge.tick, hollow: gauge.hollow });
    motion.to(`ring:${key}`, gauge.percent ?? 0, (value) =>
      dial.set(gauge.percent === undefined ? undefined : value),
    );
    const source = say.source(gauge);
    const percent =
      gauge.percent === undefined ? undefined : number(doc, say.percent(gauge.percent), source);
    percent?.setAttribute("data-key", `percent:${key}`);
    const group = el(
      doc,
      "div",
      {
        class: "gauge",
        role: "group",
        "aria-label": say.sentence(gauge),
        "data-key": `gauge:${key}`,
        "data-hollow": gauge.hollow,
      },
      el(doc, "div", { class: "dial" }, dial.root, percent),
    );
    const facts = el(doc, "div", { class: "facts" }, el(doc, "h3", {}, say.window(gauge)));
    if (gauge.left !== undefined && gauge.reset !== undefined) {
      const tip = t("tip.reset", { source, time: say.when(gauge.reset, gauge.reset - gauge.left) });
      const left = number(doc, say.length(gauge.left, true), tip);
      left.setAttribute("data-key", `left:${key}`);
      countdowns.push({ node: left, group, gauge });
      facts.append(el(doc, "p", { class: "left" }, t("resetsIn"), " ", left));
    }
    if (gauge.burn !== undefined) {
      const burn = number(doc, say.burn(gauge.burn), t("tip.burn", { source }));
      burn.setAttribute("data-key", `burn:${key}`);
      facts.append(el(doc, "p", { class: "burn" }, burn));
    }
    if (gauge.forecast) facts.append(el(doc, "p", { class: "forecast" }, say.forecast(gauge)));
    if (gauge.stale) facts.append(el(doc, "p", { class: "stale desk-muted" }, say.stale(gauge)));
    group.append(facts);
    return group;
  }

  /** @param {Board} one */
  function drawAccount(one) {
    const id = `account-${one.id}`;
    const section = el(
      doc,
      "section",
      { class: "account", "aria-labelledby": id, "data-account": one.id },
      el(
        doc,
        "header",
        { class: "desk-list-header" },
        mark(doc, say, one.agent),
        el(doc, "h2", { id }, one.label),
        one.plan
          ? el(doc, "span", { class: "desk-badge plan" }, t("plan", { plan: one.plan }))
          : undefined,
      ),
    );
    if (one.gauges.length > 0)
      section.append(
        el(doc, "div", { class: "gauges" }, ...one.gauges.map((gauge) => drawGauge(one, gauge))),
      );
    else
      section.append(
        el(doc, "p", { class: "none" }, one.capability.limits ? t("status.notYet") : t("noLimits")),
      );
    const offer = card(one);
    if (offer) section.append(offer);
    return section;
  }

  return {
    /**
     * @param {import("./app.js").Usage["state"]} state
     * @param {Board[]} board
     */
    draw(state, board) {
      const focused = doc.activeElement?.getAttribute("data-key");
      countdowns = [];
      lines = [];
      drawAccounts(board, state.account);
      empty(limits);
      limits.append(
        el(doc, "h2", { class: "sr-only" }, t("limits.label")),
        ...board.map(drawAccount),
      );
      const again = focused && doc.querySelector(`[data-key="${focused.replaceAll('"', '\\"')}"]`);
      if (again instanceof HTMLElement || again instanceof SVGElement) again.focus();
    },
    /** The countdowns' new lengths and the gauges' sentences. @param {number} now */
    tick(now) {
      for (const { node, group, gauge } of countdowns) {
        const left = Math.max(0, (gauge.reset ?? now) - now);
        node.textContent = say.length(left, true);
        group.setAttribute("aria-label", say.sentence({ ...gauge, left }));
      }
      for (const { node, one } of lines) {
        const top = /** @type {Gauge} */ (one.tightest);
        const left = Math.max(0, (top.reset ?? now) - now);
        node.setAttribute("data-tip", status({ ...one, tightest: { ...top, left } }));
      }
    },
    /** The reset times the countdowns count to. */
    resets: () => countdowns.map(({ gauge }) => gauge.reset ?? 0),
  };
}
