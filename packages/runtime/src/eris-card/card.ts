/**
 * Her answer card on the desk (ADR 0637): one card at a time, inside her card beside her (`said.ts`
 * puts it after her words), with its title, its text as prose, a small table, a chart drawn by
 * `<desk-universal-view>` and a line saying how to keep it. It leaves after its seconds, held while
 * the pointer is over it or the focus inside; Close, Escape and a newer card take it away. The
 * desk's commands (`commands.ts`) fill it; her card shows it. Both reach it by the shell's context.
 */
import type { UniversalData } from "@endue-ai/bridge";
import { defineElements } from "@endue-ai/ui/elements";
import { prose } from "../eris/prose";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import type { Card } from "./model";
import "./eris-card.css";

export interface CardWords {
  label: string;
  hint: string;
  locale: string;
}

export interface CardSlot {
  readonly el: HTMLElement;
  show(card: Card, words: CardWords): void;
  close(): void;
  showing(): boolean;
  /** Hear each show and close; returns a function that stops. */
  onChange(listener: () => void): () => void;
}

const slots = new WeakMap<object, CardSlot>();

/** The card of this shell: the same one for her card and for the commands. */
export function cardSlot(ctx: ShellCtx): CardSlot {
  let slot = slots.get(ctx);
  if (!slot) {
    slot = createSlot();
    slots.set(ctx, slot);
  }
  return slot;
}

function tableOf(table: NonNullable<Card["table"]>): HTMLElement {
  const head = h("tr", {}, ...table.columns.map((name) => h("th", { scope: "col" }, name)));
  const rows = table.rows.map((row) =>
    h("tr", {}, ...table.columns.map((_, i) => h("td", {}, row[i] == null ? "" : String(row[i])))),
  );
  return h("table", { class: "eris-card-table" }, h("thead", {}, head), h("tbody", {}, ...rows));
}

function chartOf(chart: NonNullable<Card["chart"]>, locale: string): HTMLElement[] {
  defineElements();
  const view = document.createElement("desk-universal-view") as HTMLElement & {
    view: unknown;
    data: UniversalData | null;
  };
  view.className = "eris-card-chart";
  view.setAttribute("locale", locale);
  view.setAttribute("state", "ready");
  view.view = { type: "chart", options: { chart: chart.kind } };
  view.data = { entries: chart.entries.map((entry, i) => ({ id: `p${i + 1}`, ...entry })) };
  return chart.unit ? [view, h("p", { class: "eris-card-unit" }, chart.unit)] : [view];
}

function createSlot(): CardSlot {
  const el = h("section", { class: "eris-card", hidden: true });
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seconds = 0;
  let pointed = false;
  let focused = false;
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    stop();
    if (el.hidden || pointed || focused) return;
    timer = setTimeout(close, seconds * 1000);
  };
  function close() {
    stop();
    pointed = false;
    focused = false;
    if (el.hidden) return;
    el.hidden = true;
    el.replaceChildren();
    changed();
  }
  el.addEventListener("pointerenter", () => {
    pointed = true;
    arm();
  });
  el.addEventListener("pointerleave", () => {
    pointed = false;
    arm();
  });
  el.addEventListener("focusin", () => {
    focused = true;
    arm();
  });
  el.addEventListener("focusout", (event) => {
    const next = (event as FocusEvent).relatedTarget as Node | null;
    focused = !!next && el.contains(next);
    arm();
  });
  return {
    el,
    show(card, words) {
      seconds = card.seconds;
      el.setAttribute("aria-label", card.title || words.label);
      el.replaceChildren(
        ...(card.title ? [h("h3", { class: "eris-card-title" }, card.title)] : []),
        ...(card.text
          ? [h("div", { class: "eris-card-text" }, ...prose(document, card.text))]
          : []),
        ...(card.table ? [tableOf(card.table)] : []),
        ...(card.chart ? chartOf(card.chart, words.locale) : []),
        h("p", { class: "eris-card-hint" }, words.hint),
      );
      el.hidden = false;
      arm();
      changed();
    },
    close,
    showing: () => !el.hidden,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
