/**
 * The parts of her answer that hold a number the person changes (ADR 0889): a slider between two
 * ends, and a stepper that counts up and down. Moving one sets its name for the answer's formulas
 * at once (`resolve.ts`), so the numbers and charts that read it follow with no new turn; where it
 * stands is kept with the answer, and Eris hears it with the next line. The slider is the engine's
 * own range, which the keys and a reader know, drawn over by the kit (`.desk-range`, ADR 0895).
 */
import "./sheets";
import { fillRange } from "@endue-ai/ui";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Did } from "./answers";
import type { Hooks } from "./render";
import { type ControlBlock, controlValue, type Vars } from "./resolve";
import { snap } from "./vars-read";

/** How long a slider rests before where it stands is kept with the answer. */
const REST_MS = 200;

let made = 0;

const text = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value);

/** The value as it is shown and said: "24 개월". */
const said = (block: ControlBlock, value: number, locale: string) =>
  `${text(value, locale)}${block.unit ? ` ${block.unit}` : ""}`;

function valueEl(block: ControlBlock, value: number, locale: string): HTMLElement {
  return h(
    "output",
    { class: "desk-control-value" },
    text(value, locale),
    block.unit ? h("span", { class: "desk-unit" }, block.unit) : null,
  );
}

function sliderOf(block: ControlBlock, start: number, hooks: Hooks, vars: Vars, part: string) {
  const id = `ea-control-${++made}`;
  let shown = valueEl(block, start, hooks.locale);
  let rest: ReturnType<typeof setTimeout> | undefined;
  const range = h("input", {
    class: "desk-range",
    type: "range",
    id,
    min: block.min,
    max: block.max,
    step: block.step,
    value: start,
    "aria-valuetext": said(block, start, hooks.locale),
  });
  const keep = () => {
    clearTimeout(rest);
    rest = undefined;
    hooks.did(part, snap(Number(range.value), block));
  };
  range.addEventListener("input", () => {
    const value = snap(Number(range.value), block);
    const next = valueEl(block, value, hooks.locale);
    shown.replaceWith(next);
    shown = next;
    range.setAttribute("aria-valuetext", said(block, value, hooks.locale));
    vars.set(block.name, value);
    clearTimeout(rest);
    rest = setTimeout(keep, REST_MS);
  });
  range.addEventListener("change", keep);
  fillRange(range);
  return h(
    "div",
    { class: "desk-control", "data-control": "slider" },
    h(
      "div",
      { class: "desk-control-head" },
      h("label", { class: "desk-control-label", for: id }, block.label),
      shown,
    ),
    range,
    h(
      "div",
      { class: "desk-control-ends", "aria-hidden": "true" },
      h("span", {}, text(block.min, hooks.locale)),
      h("span", {}, text(block.max, hooks.locale)),
    ),
  );
}

function stepperOf(block: ControlBlock, start: number, hooks: Hooks, vars: Vars, part: string) {
  const id = `ea-control-${++made}`;
  let value = start;
  let shown = valueEl(block, value, hooks.locale);
  shown.setAttribute("aria-live", "polite");
  const button = (by: -1 | 1) =>
    h(
      "button",
      {
        class: "icon-button",
        type: "button",
        "aria-label": `${block.label}: ${by < 0 ? hooks.words.less : hooks.words.more}`,
        onClick: () => go(by),
      },
      icon(by < 0 ? "minus" : "plus", 16),
    );
  const [less, more] = [button(-1), button(1)];
  const draw = () => {
    const next = valueEl(block, value, hooks.locale);
    next.setAttribute("aria-live", "polite");
    shown.replaceWith(next);
    shown = next;
    less.disabled = value <= block.min;
    more.disabled = value >= block.max;
  };
  const go = (by: -1 | 1) => {
    const to = snap(value + by * block.step, block);
    if (to === value) return;
    value = to;
    draw();
    vars.set(block.name, value);
    hooks.did(part, value);
  };
  less.disabled = value <= block.min;
  more.disabled = value >= block.max;
  return h(
    "div",
    { class: "desk-control", "data-control": "stepper" },
    h(
      "div",
      { class: "desk-control-head" },
      h("span", { class: "desk-control-label", id }, block.label),
      h("div", { class: "desk-stepper", role: "group", "aria-labelledby": id }, less, shown, more),
    ),
  );
}

/** A slider or a stepper, standing where the person left it. */
export function controlPart(block: ControlBlock, did: Did, hooks: Hooks, vars: Vars, part: string) {
  const start = controlValue(block, did[part]);
  return block.type === "slider"
    ? sliderOf(block, start, hooks, vars, part)
    : stepperOf(block, start, hooks, vars, part);
}
