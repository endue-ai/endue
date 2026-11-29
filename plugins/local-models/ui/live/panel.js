// A loaded model's readings on screen, wherever they show: the model's, then the computer's. A panel
// stays the same element for its place and model, and is drawn again with each sample, so a redraw of
// the view around it puts it back with its focus and its numbers on their way.
import { h } from "../dom.js";
import { createMotion } from "./motion.js";
import { REASONS } from "./reading.js";
import { KEPT_MS } from "./ring.js";
import { createSpark } from "./spark.js";
import { createTip } from "./tip.js";
import { GROUPS, sourceText, valueText } from "./words.js";

/**
 * @typedef {import("./reading.js").Known} Known
 * @typedef {import("./reading.js").Reading} Reading
 * @typedef {import("./words.js").Messages} Messages
 */

/** The readings with a line of their recent values. */
const LINES = new Set(["generation", "context", "memory", "gpu"]);
let ids = 0;

/**
 * @param {{
 *   live: Pick<import("./live.js").Live, "latest" | "points" | "on" | "allow">,
 *   messages: Messages,
 *   motion?: import("./motion.js").Motion,
 *   spanMs?: number,
 * }} options `spanMs` is how much time the lines show.
 */
export function createPanels({ live, messages, motion = createMotion(), spanMs = KEPT_MS }) {
  const { t } = messages;
  const tip = createTip();
  /** @type {Map<string, { key: string, el: HTMLElement, draw: () => void }>} */
  const panels = new Map();

  /** One reading: its name, its value or why there is none, and its line. @param {string} name @param {string} key */
  function createRow(name, key) {
    const id = `lm-live-${++ids}`;
    const label = h("dt.lm-live-name", { id: `${id}-name` });
    const about = h("span", { id: `${id}-about`, hidden: true });
    const value = h("span.lm-live-value", {
      id,
      tabindex: 0,
      role: "group",
      "aria-labelledby": `${id}-name ${id}`,
      "aria-describedby": `${id}-about`,
    });
    const absent = h("span.lm-live-missing");
    const line = LINES.has(name) ? createSpark() : undefined;
    const body = h("dd.lm-live-body");
    /** @type {Known | undefined} */
    let known;
    /** The number on screen, which may be on its way. @type {number | undefined} */
    let at;
    let stop = () => {};
    tip.attach(value, () => about.textContent ?? "");

    /** @param {Reading} reading */
    function drawValue(reading) {
      const before = known;
      if ("missing" in reading) {
        stop();
        known = undefined;
        at = undefined;
        absent.textContent = t(reading.missing);
        return [absent];
      }
      known = reading;
      about.textContent = sourceText(messages, reading);
      value.dataset.source = reading.source;
      const put = (/** @type {number | string} */ shown) => {
        at = typeof shown === "number" ? shown : undefined;
        value.textContent = valueText(messages, shown, reading.unit);
      };
      const moves = typeof reading.value === "number" && before?.unit === reading.unit;
      // A number already on its way to the same value is left alone.
      if (moves && before.value === reading.value && at !== reading.value) return [value, about];
      stop();
      if (moves && at !== undefined) stop = motion.run(at, Number(reading.value), put);
      else put(reading.value);
      return [value, about];
    }

    /** @param {number} now */
    function drawLine(now) {
      const points = live.points(key).map((point) => {
        const reading = point.readings[name];
        const found = reading && "value" in reading ? reading.value : undefined;
        return { at: point.at, value: typeof found === "number" ? found : undefined };
      });
      const values = points.flatMap((p) => (p.value === undefined ? [] : [p.value]));
      if (!line || !values.length || !known) return [];
      const text = (/** @type {number} */ n) => valueText(messages, n, known?.unit ?? "");
      const [low, high] = [Math.min(...values), Math.max(...values)].map(text);
      const title = t(`live.name.${name}`);
      const said = t("live.spark", { name: title, low: low ?? "", high: high ?? "" });
      line.draw(points, { now, spanMs, label: said });
      return [line.el];
    }

    return {
      el: h("div.lm-live-reading", { dataset: { reading: name } }, label, body),
      /** @param {Reading} reading @param {number} now */
      draw(reading, now) {
        label.textContent = t(`live.name.${name}`);
        place(body, [...drawValue(reading), ...drawLine(now)]);
      },
    };
  }

  /** @param {string} key */
  function createPanel(key) {
    /** @type {Map<string, ReturnType<typeof createRow>>} */
    const rows = new Map();
    const allow = h("button.desk-btn.desk-btn-quiet.lm-live-allow", {
      type: "button",
      onClick: () => void live.allow(),
    });
    const groups = Object.entries(GROUPS).map(([word, names]) => {
      const title = h("h4.lm-live-title", { id: `lm-live-${++ids}` });
      const list = h("dl.lm-live-list");
      const el = h(
        "div.lm-live-group",
        { role: "group", "aria-labelledby": title.id },
        title,
        list,
      );
      return { word, names, title, list, el };
    });
    const el = h(
      "div.lm-live",
      { role: "group", hidden: true },
      groups.map((group) => group.el),
      allow,
    );

    function draw() {
      const sample = live.latest();
      const model = sample?.models.find((m) => m.key === key);
      el.hidden = !model;
      if (!sample || !model) return;
      el.setAttribute("aria-label", t("live.panel", { name: model.name }));
      for (const { word, names, title, list } of groups) {
        title.textContent = t(word);
        const shown = names.flatMap((name) => {
          const reading = model.readings[name];
          if (!reading) return [];
          const row = rows.get(name) ?? createRow(name, key);
          rows.set(name, row);
          row.draw(reading, sample.at);
          return [row.el];
        });
        place(list, shown);
      }
      allow.textContent = t("live.allow");
      allow.hidden = !Object.values(model.readings).some(
        (reading) => "missing" in reading && reading.missing === REASONS.permission,
      );
    }
    return { key, el, draw };
  }

  function draw() {
    const keys = new Set(live.latest()?.models.map((model) => model.key));
    for (const [id, panel] of panels) {
      panel.draw();
      // One still on the page may be there for a model whose first reading has yet to come.
      if (!keys.has(panel.key) && !panel.el.isConnected) panels.delete(id);
    }
    tip.refresh();
  }
  const offs = [live.on(draw), messages.onChange(draw)];

  return {
    /** The panel of a model in one place of the window. @param {string} where @param {string} key @returns {HTMLElement} */
    of(where, key) {
      const id = `${where} ${key}`;
      const panel = panels.get(id) ?? createPanel(key);
      if (!panels.has(id)) {
        panels.set(id, panel);
        panel.draw();
      }
      return panel.el;
    },
    close() {
      for (const off of offs) off();
      tip.close();
      panels.clear();
    },
  };
}

/** Put the nodes in place, and leave alone what is already there. @param {Element} parent @param {Element[]} nodes */
function place(parent, nodes) {
  if (nodes.length !== parent.children.length || nodes.some((n, i) => n !== parent.children[i]))
    parent.replaceChildren(...nodes);
}

/** @typedef {ReturnType<typeof createPanels>} Panels */
