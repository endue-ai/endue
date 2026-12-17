// The left side: a rail of sections (Collections, Environments, History, Runner, AI) and the panel
// of the one chosen, which can be hidden (Mod+B) and resized. Features add their sections; this
// file only switches between them, and draws History.

import { HISTORY_MAX } from "./app.js";
import { button, h, icon, methodBadge } from "./dom.js";
import { ago, bytes, clock, dayOf, duration, statusClass } from "./format.js";
import { confirm, showMenu } from "./menu.js";
import { methodClass } from "./model.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {{ id: string, label: string, icon: import("./dom.js").IconName, order: number,
 *   draw(S: Studio): { el: HTMLElement, redraw?(): void, topics?: import("./app.js").Topic[] } }} RailItem
 *   `label`: a message's id.
 */

/** @type {RailItem[]} */
export const RAIL = [];

/** @param {RailItem} item */
export function addRail(item) {
  const at = RAIL.findIndex((r) => r.id === item.id);
  if (at >= 0) RAIL[at] = item;
  else RAIL.push(item);
  RAIL.sort((a, b) => a.order - b.order);
}

/** @param {Studio} S */
export function sideBar(S) {
  const rail = h("nav.as-rail");
  const panel = h("aside.as-side");
  const grip = h("div.as-side-grip", {
    role: "separator",
    "aria-orientation": "vertical",
  });
  /** @type {ReturnType<RailItem["draw"]> | undefined} */
  let shown;
  /** @type {(() => void)[]} */
  let offs = [];

  const drawRail = () => {
    const { rail: chosen, side } = S.app.state.layout;
    rail.replaceChildren(
      h("div.as-rail-mark", { title: "API Studio" }, icon("mark", 20)),
      ...RAIL.map((item) =>
        h(
          `button.desk-icon-btn.as-rail-btn${item.id === chosen && side ? ".is-active" : ""}`,
          {
            type: "button",
            "aria-label": t(item.label),
            title: t(item.label),
            "aria-pressed": String(item.id === chosen && side),
            onClick: () => {
              if (item.id === chosen) S.app.layout({ side: !side });
              else S.app.layout({ rail: item.id, side: true });
            },
          },
          icon(item.icon, 19),
          h("span.as-rail-label", null, t(item.label)),
        ),
      ),
      h("span.as-grow"),
      h(
        "button.desk-icon-btn.as-rail-btn",
        {
          type: "button",
          "aria-label": t("side.settings"),
          title: t("side.settings"),
          onClick: () => S.openSettings(),
        },
        icon("settings", 19),
      ),
    );
  };
  const drawPanel = () => {
    for (const off of offs) off();
    offs = [];
    const { rail: chosen, side, sideWidth } = S.app.state.layout;
    panel.hidden = !side;
    grip.hidden = !side;
    panel.style.width = `${sideWidth}px`;
    const item = RAIL.find((r) => r.id === chosen) ?? RAIL[0];
    if (!item || !side) return;
    shown = item.draw(S);
    panel.replaceChildren(shown.el);
    for (const topic of shown.topics ?? []) offs.push(S.app.on(topic, () => shown?.redraw?.()));
  };
  let last = "";
  S.app.on("layout", () => {
    const { rail: r, side, sideWidth } = S.app.state.layout;
    const key = `${r}|${side}`;
    panel.style.width = `${sideWidth}px`;
    if (key === last) return;
    last = key;
    drawRail();
    drawPanel();
  });
  grip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const start = event.clientX;
    const from = S.app.state.layout.sideWidth;
    const move = (/** @type {PointerEvent} */ e) =>
      S.app.layout({ sideWidth: Math.max(200, Math.min(520, from + e.clientX - start)) });
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
  last = `${S.app.state.layout.rail}|${S.app.state.layout.side}`;
  /** Draw all of it in the language the page speaks now. */
  const relang = () => {
    rail.setAttribute("aria-label", t("side.sections"));
    panel.setAttribute("aria-label", t("side.panel"));
    grip.setAttribute("aria-label", t("side.resize"));
    drawRail();
    drawPanel();
  };
  relang();
  return { rail, panel, grip, redraw: drawPanel, relang };
}

/**
 * A side panel's header, the window's header row: the open section's title and a few buttons.
 * @param {string} title @param {...Node} tools
 */
export function panelHead(title, ...tools) {
  return h(
    "div.as-side-head.desk-bar",
    null,
    h("h2.desk-bar-title", null, title),
    h("div.as-side-tools", null, ...tools),
  );
}

/** A search field for a side panel. @param {string} label @param {(q: string) => void} onInput */
export function panelSearch(label, onInput) {
  const input = /** @type {HTMLInputElement} */ (
    h("input.desk-field.as-side-search", {
      type: "search",
      placeholder: label,
      "aria-label": label,
    })
  );
  input.addEventListener("input", () => onInput(input.value.trim().toLowerCase()));
  return h("div.as-side-searchbox", null, icon("search", 14), input);
}

/** @param {Studio} S */
function historyPanel(S) {
  let query = "";
  const list = h("div.as-side-list", { role: "list" });
  const draw = () => {
    const items = S.app.state.history.filter(
      (e) => !query || `${e.method} ${e.url} ${e.name}`.toLowerCase().includes(query),
    );
    if (!items.length) {
      list.replaceChildren(
        h(
          "div.as-side-empty.desk-empty",
          null,
          icon("history", 22),
          h("p.desk-empty-title", null, t(query ? "history.noMatch" : "history.empty")),
          h("p.as-hint", null, t("history.kept", { count: HISTORY_MAX })),
        ),
      );
      return;
    }
    /** @type {Node[]} */
    const out = [];
    let day = "";
    for (const e of items) {
      const d = dayOf(e.at);
      if (d !== day) {
        day = d;
        out.push(h("div.as-side-group", null, d));
      }
      out.push(
        h(
          "div.as-hist.desk-row",
          {
            role: "listitem",
            tabindex: "0",
            title: `${e.method} ${e.url}\n${clock(e.at, true)}`,
            onClick: () => S.openHistory(e),
            onKeydown: (/** @type {KeyboardEvent} */ k) => k.key === "Enter" && S.openHistory(e),
            onContextmenu: (/** @type {MouseEvent} */ ev) => {
              ev.preventDefault();
              showMenu(
                [
                  { label: t("history.open"), icon: "plus", run: () => S.openHistory(e) },
                  {
                    label: t("history.save"),
                    icon: "download",
                    run: () => S.saveHistory?.(e),
                  },
                  "-",
                  {
                    label: t("history.remove"),
                    icon: "trash",
                    danger: true,
                    run: () => S.app.setHistory(S.app.state.history.filter((x) => x.id !== e.id)),
                  },
                ],
                { x: ev.clientX, y: ev.clientY },
              );
            },
          },
          methodBadge(e.method, methodClass(e.method)),
          h(
            "span.as-hist-main",
            null,
            h("span.as-hist-url", null, e.url.replace(/^https?:\/\//, "") || e.name),
            h(
              "span.as-hist-meta",
              null,
              ago(e.at),
              e.time ? ` · ${duration(e.time)}` : "",
              e.size ? ` · ${bytes(e.size)}` : "",
            ),
          ),
          h(
            `span.status-dot.s-${e.error && !e.status ? "server" : statusClass(e.status)}`,
            { title: e.error ?? String(e.status) },
            e.status ? String(e.status) : t("history.failed"),
          ),
        ),
      );
    }
    list.replaceChildren(...out);
  };
  draw();
  const el = h(
    "div.as-panel",
    null,
    panelHead(
      t("history.title"),
      button({
        label: t("history.clearTitle"),
        icon: "trash",
        hideLabel: true,
        onClick: async () => {
          if (
            await confirm(t("history.clearTitle"), t("history.clearText"), t("history.clear"), true)
          )
            S.app.setHistory([]);
        },
      }),
    ),
    panelSearch(t("history.filter"), (q) => {
      query = q;
      draw();
    }),
    list,
  );
  return { el, redraw: draw, topics: /** @type {import("./app.js").Topic[]} */ (["history"]) };
}

addRail({ id: "history", label: "history.title", icon: "history", order: 30, draw: historyPanel });
