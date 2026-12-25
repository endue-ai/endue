/**
 * Find in conversation and pinned messages in an agent's window (ADR 0750), as endue.ai's find bar
 * and pins: the head's Find and Pinned buttons (and Ctrl or ⌘ F); a bar over the thread that endue
 * AI searches the whole conversation for, counting the matches, showing the current one's snippet
 * with its words marked and moving to it, reading older pages until it is held; each message's Pin
 * or Unpin; and the conversation's pins, each with Go to message and Unpin.
 */

import type { StudioFoundMessage, StudioMessage, StudioPinnedMessage } from "@endue-ai/bridge";
import type { StudioThreadBridge } from "../../../bridge/types";
import { failureLine } from "../../../failure";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h, render } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { ThreadControl } from "./controller";
import { when } from "./model";

/** How long typing rests before endue AI is asked. */
const DEBOUNCE_MS = 250;

export interface ThreadTools {
  /** The find bar and the pins, over the thread; empty while both are closed. */
  el: HTMLElement;
  /** The head's Find and Pinned buttons. */
  head(): Child[];
  /** Pin or unpin a message of the thread. */
  pin(m: StudioMessage): void;
  /** Ctrl or ⌘ F opens the bar; Escape closes it. */
  key(e: KeyboardEvent): void;
  /** Another conversation shows: the bar and the pins close. */
  reset(): void;
}

interface FindState {
  open: boolean;
  query: string;
  status: "idle" | "short" | "searching" | "read" | "failed";
  matches: StudioFoundMessage[];
  truncated: boolean;
  at: number;
}

interface PinsState {
  open: boolean;
  /** The conversation the pins were read for. */
  for?: string;
  status: "reading" | "read" | "failed";
  items: StudioPinnedMessage[];
}

export function threadTools(
  ctx: ShellCtx,
  bridge: StudioThreadBridge,
  control: ThreadControl,
  list: HTMLElement,
  redrawHead: () => void,
): ThreadTools | undefined {
  const { find, pin, pins } = bridge;
  if (!find || !pin || !pins) return undefined;
  const t = (key: EndueKey, vars?: Record<string, string | number>) => text(ctx, key, vars);
  const el = h("div", { class: "thread-findbar", "data-thread-tools": "" });
  const fresh = (): FindState => ({
    open: false,
    query: "",
    status: "idle",
    matches: [],
    truncated: false,
    at: 0,
  });
  let f = fresh();
  let p: PinsState = { open: false, status: "read", items: [] };
  let failure = "";
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const conversation = () => control.thread().conversationId;

  /** Move to a match: read older pages until its row is held, then show and mark it. */
  async function go(messageId: string) {
    const held = await control.reveal(messageId);
    if (!held) return;
    for (const other of list.querySelectorAll("[data-found]")) other.removeAttribute("data-found");
    const row = list.querySelector<HTMLElement>(`[data-message="${CSS.escape(messageId)}"]`);
    row?.setAttribute("data-found", "");
    row?.scrollIntoView?.({ block: "center" });
  }

  async function search(query: string) {
    const id = conversation();
    const words = query.trim();
    const mine = ++asked;
    if (!id || [...words].length < 2) {
      f = { ...f, status: words ? "short" : "idle", matches: [], at: 0 };
      draw();
      return;
    }
    f = { ...f, status: "searching" };
    draw();
    try {
      const read = await find?.(id, words);
      if (mine !== asked || !read) return;
      f = { ...f, status: "read", matches: read.matches, truncated: read.truncated, at: 0 };
      draw();
      const first = read.matches[0];
      if (first) await go(first.messageId);
    } catch {
      if (mine !== asked) return;
      f = { ...f, status: "failed", matches: [] };
      draw();
    }
  }

  const step = (by: number) => {
    const n = f.matches.length;
    if (!n) return;
    f = { ...f, at: (f.at + by + n) % n };
    draw();
    const match = f.matches[f.at];
    if (match) void go(match.messageId);
  };

  async function readPins() {
    const id = conversation();
    if (!id) return;
    p = { ...p, for: id, status: "reading" };
    draw();
    try {
      const items = (await pins?.(id)) ?? [];
      if (conversation() === id) p = { ...p, status: "read", items };
    } catch {
      if (conversation() === id) p = { ...p, status: "failed" };
    }
    draw();
    redrawHead();
  }

  async function toggle(messageId: string, pinned: boolean) {
    const id = conversation();
    if (!id) return;
    failure = "";
    try {
      const at = await pin?.(id, messageId, pinned);
      control.pinned(messageId, at);
      await readPins();
    } catch {
      failure = t("pinFailed");
    }
    draw();
    redrawHead();
  }

  const openFind = () => {
    f = { ...f, open: true };
    draw();
    el.querySelector<HTMLInputElement>("[data-field=find]")?.select();
    el.querySelector<HTMLInputElement>("[data-field=find]")?.focus();
  };
  const closeFind = () => {
    asked++;
    f = fresh();
    for (const other of list.querySelectorAll("[data-found]")) other.removeAttribute("data-found");
    draw();
  };

  const counter = () => {
    if (f.status === "short") return t("findShort");
    if (f.status === "searching") return t("findSearching");
    if (f.status === "failed") return t("findFailed");
    if (f.status !== "read") return "";
    if (!f.matches.length) return t("findNone");
    const vars = { at: f.at + 1, total: f.matches.length };
    return t(f.truncated ? "findCounterMore" : "findCounter", vars);
  };

  /** A snippet with the words endue AI matched marked. */
  const snippet = (m: StudioFoundMessage): Child[] => {
    const chars = [...m.snippet];
    const out: Child[] = [];
    let from = 0;
    for (const span of m.spans) {
      if (span.start < from) continue;
      out.push(chars.slice(from, span.start).join(""));
      out.push(h("mark", {}, chars.slice(span.start, span.end).join("")));
      from = span.end;
    }
    out.push(chars.slice(from).join(""));
    return out;
  };

  const bar = () =>
    h(
      "div",
      { class: "thread-find", role: "search", "aria-label": t("findLabel") },
      h(
        "div",
        { class: "thread-find-row" },
        h("input", {
          class: "input desk-search thread-find-field",
          type: "search",
          value: f.query,
          placeholder: t("findPlaceholder"),
          "aria-label": t("findLabel"),
          "data-field": "find",
          maxlength: "64",
          onInput: (e: Event) => {
            f = { ...f, query: (e.target as HTMLInputElement).value };
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => void search(f.query), DEBOUNCE_MS);
          },
          onKeydown: (e: KeyboardEvent) => {
            if (e.key === "Enter") {
              e.preventDefault();
              step(e.shiftKey ? -1 : 1);
            }
          },
        }),
        h("span", { class: "thread-find-count", role: "status", "data-find-count": "" }, counter()),
        tool("find-prev", "findPrev", "chevron-up", () => step(-1), !f.matches.length),
        tool("find-next", "findNext", "chevron-down", () => step(1), !f.matches.length),
        tool("find-close", "findClose", "close", closeFind),
      ),
      f.matches[f.at]
        ? h(
            "p",
            { class: "thread-find-snippet", "data-find-snippet": "" },
            snippet(f.matches[f.at] as StudioFoundMessage),
          )
        : null,
    );

  function tool(action: string, label: EndueKey, glyph: string, run: () => void, off = false) {
    return h(
      "button",
      {
        class: "icon-button",
        type: "button",
        "aria-label": t(label),
        title: t(label),
        "data-action": action,
        ...(off ? { disabled: true } : {}),
        onClick: run,
      },
      icon(glyph, 14),
    );
  }

  const pinRow = (pin: StudioPinnedMessage) =>
    h(
      "li",
      { class: "thread-pin", "data-pin": pin.messageId },
      h(
        "div",
        { class: "thread-pin-head" },
        h("span", { class: "thread-pin-who" }, pin.role === "user" ? t("pinsYou") : t("pinsAgent")),
        h(
          "time",
          { class: "thread-time", datetime: pin.pinnedAt },
          when(ctx.store.get().lang, pin.pinnedAt, ctx.wall()),
        ),
      ),
      h("p", { class: "thread-pin-text" }, pin.removed ? t("pinsRemoved") : pin.text),
      h(
        "div",
        { class: "thread-pin-actions" },
        pin.removed
          ? null
          : h(
              "button",
              {
                class: "btn btn-xs",
                type: "button",
                "data-action": "pin-go",
                onClick: () => void go(pin.messageId),
              },
              t("pinsGo"),
            ),
        h(
          "button",
          {
            class: "btn btn-xs",
            type: "button",
            "data-action": "pin-remove",
            onClick: () => void toggle(pin.messageId, false),
          },
          t("pinUnpin"),
        ),
      ),
    );

  const pinsPanel = () =>
    h(
      "section",
      { class: "thread-pins", "aria-label": t("pinsTitle"), "data-pins": "" },
      h(
        "header",
        { class: "thread-pins-head" },
        h("h3", { class: "thread-pins-title" }, t("pinsTitle")),
        tool("pins-close", "inspClose", "close", () => {
          p = { ...p, open: false };
          draw();
        }),
      ),
      p.status === "reading" && !p.items.length
        ? h("p", { class: "thread-note", role: "status" }, t("pinsLoading"))
        : p.status === "failed"
          ? failureLine({ text: t("pinsFailed") })
          : p.items.length
            ? h("ol", { class: "thread-pin-list" }, p.items.map(pinRow))
            : h(
                "div",
                { class: "thread-note", "data-none": "" },
                h("p", {}, t("pinsEmpty")),
                h("p", {}, t("pinsEmptyHint")),
              ),
    );

  function draw() {
    const held = el.contains(document.activeElement) ? document.activeElement : null;
    const caret = held instanceof HTMLInputElement ? held.selectionStart : null;
    render(el, () => [
      f.open ? bar() : null,
      failure ? failureLine({ text: failure }) : null,
      p.open ? pinsPanel() : null,
    ]);
    el.hidden = !f.open && !p.open && !failure;
    if (held instanceof HTMLInputElement && f.open) {
      const field = el.querySelector<HTMLInputElement>("[data-field=find]");
      field?.focus();
      if (caret !== null) field?.setSelectionRange(caret, caret);
    }
  }
  draw();

  return {
    el,
    head() {
      const id = conversation();
      if (!id) return [];
      // The pins are read once a conversation shows, for the count; again after each change.
      if (p.for !== id) void readPins();
      const count = p.for === id ? p.items.length : 0;
      return [
        h(
          "button",
          {
            class: "icon-button thread-head-tool",
            type: "button",
            "aria-label": t("findLabel"),
            title: t("findLabel"),
            "aria-pressed": f.open ? "true" : "false",
            "data-action": "find-open",
            onClick: () => (f.open ? closeFind() : openFind()),
          },
          icon("search", 16),
        ),
        h(
          "button",
          {
            class: "icon-button thread-head-tool",
            type: "button",
            "aria-label": t("pinsAria", { n: count }),
            title: t("pinsTitle"),
            "aria-pressed": p.open ? "true" : "false",
            "data-action": "pins-open",
            onClick: () => {
              p = { ...p, open: !p.open };
              draw();
              redrawHead();
            },
          },
          icon("pin", 16),
          count ? h("span", { class: "thread-head-count" }, String(count)) : null,
        ),
      ];
    },
    pin: (m) => void toggle(m.id, !m.pinnedAt),
    key(e) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f" && conversation()) {
        e.preventDefault();
        openFind();
      } else if (e.key === "Escape" && f.open && el.contains(e.target as Node)) {
        e.preventDefault();
        closeFind();
      }
    },
    reset() {
      closeFind();
      p = { open: false, status: "read", items: [] };
      failure = "";
      draw();
    },
  };
}
