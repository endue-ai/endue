// The DOM for the permissions app, a page that covers the desk as an overlay: the prompt dialog and
// the approval card (ADR 0078) in front, and the list of grants and refusals when the person opens
// it. Native buttons, headings, alert dialogs and a status live region carry the keyboard and screen
// reader behaviour; the words come from the model. A card's keys answer nothing for a moment after it
// shows (arming.js), and it says `data-armed` once they do.

import { drawAppReview } from "./app-review.js";
import { ARM_MS, createArming } from "./arming.js";
import { isAgent } from "./describe.js";
import { makers } from "./dom.js";
import { listRows } from "./list-view.js";
import { filterList } from "./model.js";
import { drawSame } from "./review-view.js";
import { drawRows } from "./sheet-view.js";
import { headQuestion } from "./whose.js";

/**
 * @typedef {import("./model.js").GrantList} GrantList
 * @typedef {import("./model.js").PromptModel} PromptModel
 * @typedef {import("./approval.js").CardModel} CardModel
 * @typedef {import("./refusals.js").RefusalItem} RefusalItem
 * @typedef {import("./controller.js").Choice} Choice
 * @typedef {{ revoke(grantId: string): unknown, allow(key: string): unknown,
 *   answer(choice: Choice): unknown, key(key: string): boolean, close(): unknown,
 *   dismiss(): unknown, open?(id: string): unknown,
 *   turn?(promptId: string, on: boolean): unknown }} Actions
 */

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {import("./words.js").Say} t
 * @param {{ now?(): number, setTimer?(fn: () => void, ms: number): unknown }} [options]
 */
export function createView(doc, actions, t, options = {}) {
  const arming = createArming(options.now ? { now: options.now } : {});
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  /**
   * A new card: its keys wait, and it is marked armed once they answer. One that changed where it
   * stood (`inPlace`: a request joined the sheet) holds a pointer's press back for as long.
   */
  const arm = (/** @type {HTMLElement} */ box, inPlace = false) => {
    arming.start(inPlace);
    box.removeAttribute("data-armed");
    setTimer(() => {
      if (arming.armed()) box.setAttribute("data-armed", "");
    }, ARM_MS);
  };
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const list = byId("grants");
  const listTitle = byId("grants-title");
  const summary = byId("grants-summary");
  const filter = /** @type {HTMLInputElement} */ (byId("grants-filter"));
  const empty = byId("grants-empty");
  /** The list as the core gave it, before the filter. @type {GrantList | null} */
  let whole = null;
  filter.addEventListener("input", () => whole && api.grants(whole));
  const groups = byId("grants-groups");
  const agents = byId("agents");
  const agentGroups = byId("agents-groups");
  const refused = byId("refused");
  const refusedList = byId("refused-list");
  const dialog = byId("prompt");
  const status = byId("status");
  const choice = (/** @type {string} */ answer) =>
    /** @type {HTMLButtonElement} */ (dialog.querySelector(`[data-answer=${answer}]`));
  const refuse = choice("refuse");
  const parent = choice("parent");
  const always = choice("always");
  const card = byId("approval");
  const pick = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (card.querySelector(selector));

  const { el, warning } = makers(doc, t);

  /** The prompt and the card on screen, where focus was before the first one, whether the list is. */
  let shown = /** @type {string | null} */ (null);
  /** The requests the prompt showed: a sheet's rows, else the one. @type {string[]} */
  let shownRows = [];
  let shownCard = /** @type {string | null} */ (null);
  let returnTo = /** @type {Element | null} */ (null);
  let listOpen = false;

  for (const box of [dialog, card]) {
    box.addEventListener("click", (event) => {
      const button = /** @type {HTMLElement} */ (event.target).closest("button[data-answer]");
      if (!(button instanceof HTMLElement)) return;
      if (arming.ignores(event.detail)) return event.preventDefault();
      actions.answer(/** @type {Choice} */ (button.dataset.answer));
    });
  }

  byId("grants-close").addEventListener("click", () => actions.close());
  // A press beside the list closes it; beside a card nothing happens: the card waits for an answer.
  byId("scrim").addEventListener("click", () => actions.dismiss());

  const swallow = (/** @type {KeyboardEvent} */ event) => {
    const asking = !dialog.hidden || !card.hidden;
    if (!asking || !arming.swallows(/** @type {"keydown" | "keyup"} */ (event.type), event.key))
      return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  };
  doc.addEventListener("keyup", swallow, true);
  doc.addEventListener("keydown", (event) => {
    if (swallow(event)) return;
    const open = !dialog.hidden ? dialog : !card.hidden ? card : !list.hidden ? list : null;
    if (actions.key(event.key)) event.preventDefault();
    else if (event.key === "Tab" && open) keepFocusIn(event, open);
  });

  /** Tab and Shift+Tab cycle through the open panel's buttons, switches and preview while it is open. */
  const keepFocusIn = (/** @type {KeyboardEvent} */ event, /** @type {HTMLElement} */ box) => {
    const buttons = [...box.querySelectorAll("button, input, pre[tabindex]")].filter(
      (el) => !(/** @type {HTMLElement} */ (el).closest("[hidden]")),
    );
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = doc.activeElement;
    if (!first || !last) return;
    if (!box.contains(active) || (event.shiftKey ? active === first : active === last)) {
      event.preventDefault();
      /** @type {HTMLElement} */ (event.shiftKey ? last : first).focus();
    }
  };

  /** The list goes behind a dialog that opens, and comes back with focus when none is open. */
  const cover = () => {
    if (shown === null && shownCard === null) returnTo = doc.activeElement;
    list.hidden = true;
    list.inert = true;
  };
  const uncover = () => {
    if (shown !== null || shownCard !== null) return;
    list.hidden = !listOpen;
    list.inert = !listOpen;
    const back = returnTo instanceof HTMLElement && returnTo.isConnected ? returnTo : listTitle;
    returnTo = null;
    if (listOpen) back.focus();
  };

  /** A preview's lines, each marked added, removed or the like. */
  const previewLines = (/** @type {import("./approval.js").Preview} */ preview) =>
    preview.lines.flatMap((line, i) => [
      ...(i > 0 ? ["\n"] : []),
      el("span", { className: `line ${line.change}` }, line.text),
    ]);

  const { group, refusal } = listRows(doc, t, actions);

  const api = {
    /** @param {boolean} open */
    sheet(open) {
      listOpen = open;
      if (shown !== null || shownCard !== null) return;
      list.hidden = !open;
      list.inert = !open;
      if (open) listTitle.focus();
    },

    /** @param {RefusalItem[]} items */
    refusals(items) {
      const before = [...refusedList.querySelectorAll("button")].indexOf(
        /** @type {HTMLButtonElement} */ (doc.activeElement),
      );
      refusedList.replaceChildren(...items.map(refusal));
      refused.hidden = items.length === 0;
      if (before < 0) return;
      const after = [...refusedList.querySelectorAll("button")];
      (after[Math.min(before, after.length - 1)] ?? listTitle).focus();
    },

    /** @param {GrantList} all */
    grants(all) {
      whole = all;
      const model = filterList(all, filter.value);
      // A revoked row takes its button with it: keep focus at the same place in the list.
      const buttons = () => [...list.querySelectorAll(".caller button")];
      const before = buttons().indexOf(/** @type {HTMLButtonElement} */ (doc.activeElement));
      summary.textContent = model.summary;
      const none = model.groups.length === 0 && model.agents.length === 0;
      const held = all.groups.length + all.agents.length > 0;
      filter.hidden = !held;
      empty.hidden = !none;
      empty.textContent = held ? t("list.noMatch", { text: filter.value.trim() }) : t("list.empty");
      groups.replaceChildren(...model.groups.map((entry, i) => group(entry, i)));
      agentGroups.replaceChildren(...model.agents.map((entry, i) => group(entry, i, "h3")));
      agents.hidden = model.agents.length === 0;
      if (before < 0) return;
      const after = buttons();
      (after[Math.min(before, after.length - 1)] ?? listTitle).focus();
    },

    /** @param {PromptModel | null} model */
    prompt(model) {
      if (!model) {
        if (shown === null) return;
        shown = null;
        shownRows = [];
        dialog.hidden = true;
        uncover();
        return;
      }
      cover();
      byId("prompt-title").textContent = model.title;
      headQuestion(dialog, model.caller);
      const what = byId("prompt-what");
      // A sheet (together.js) lists its requests, each with its own reason and switch.
      drawRows(dialog, model.rows, t, (id, on) => actions.turn?.(id, on));
      what.replaceChildren(t("prompt.wants"), " ", el("strong", {}, model.permission));
      if (model.scope) what.append(" ", el("code", { className: "scope" }, model.scope));
      for (const { permission, scope } of model.related ?? []) {
        what.append(el("br", {}), el("strong", {}, permission));
        if (scope) what.append(" ", el("code", { className: "scope" }, scope));
      }
      // An app's review lists all it declares in place of one permission and a reason, and its
      // lead says how long Allow lasts.
      drawAppReview(byId("prompt-review"), model.appReview, t);
      for (const id of ["prompt-what", "prompt-why"])
        byId(id).hidden = Boolean(model.appReview || model.rows);
      byId("prompt-revoke").hidden = Boolean(model.appReview);
      byId("prompt-warning").replaceChildren(...(model.warning ? [warning(model.warning)] : []));
      byId("prompt-why").replaceChildren(
        ...(model.reason
          ? [t("prompt.reason"), " ", el("q", {}, model.reason)]
          : [t("prompt.reasonNone")]),
      );
      const effects = byId("prompt-effects");
      const agent = isAgent(model.caller.id);
      const files = agent && model.permissionKind === "fs:write";
      const facts = agent && model.permissionKind === "memory:write";
      effects.hidden = !files && !facts;
      if (files) {
        effects.textContent = t("prompt.effectsFiles");
      } else if (facts) {
        effects.textContent = t("prompt.effectsFacts");
      }
      // Two answers (ADR 0917): Allow, which lasts until revoked, then Don't allow. A broad request
      // (a shell, the home folder…) is never nudged: its Allow is a plain button, not recommended.
      always.classList.toggle("desk-btn-primary", model.recommended);
      /** @type {HTMLElement} */ (always.querySelector(".recommended")).hidden = !model.recommended;
      // A sheet's Allow says how much it allows, and has nothing to allow with every row off.
      /** @type {HTMLElement} */ (always.querySelector("[data-t]")).textContent =
        model.allowLabel ?? t("answer.allow");
      always.disabled = model.canAllow === false;
      // The parent folder, when the core offers it, is a second way to allow.
      parent.hidden = !model.parent;
      parent.textContent = model.parent?.label ?? "";
      byId("prompt-waiting").textContent =
        model.waiting > 0 ? t("waiting", { count: model.waiting }) : "";
      dialog.hidden = false;
      // The least destructive action takes focus, so a stray Enter never grants anything. A sheet
      // another request joined is a new question where the old one stood: it waits again, and a
      // pointer on its way to Allow waits with the keys.
      const rows = (model.rows ?? [model]).map((row) => row.promptId);
      if (model.promptId !== shown) {
        refuse.focus();
        arm(dialog);
      } else if (rows.some((id) => !shownRows.includes(id))) {
        refuse.focus();
        arm(dialog, true);
      }
      shown = model.promptId;
      shownRows = rows;
    },

    /** @param {CardModel | null} model */
    approval(model) {
      if (!model) {
        if (shownCard === null) return;
        shownCard = null;
        card.hidden = true;
        uncover();
        return;
      }
      cover();
      pick("#approval-title").textContent = model.title;
      headQuestion(card, model.caller);
      const what = pick("#approval-what");
      what.replaceChildren(
        t("approval.what", { action: model.action }),
        " ",
        el("code", {}, model.target),
      );
      const { preview, size, lasts, risk } = model;
      pick("#approval-risk").replaceChildren(...(risk ? [warning(risk.text, risk.title)] : []));
      const pre = pick("#approval-preview");
      pre.hidden = !preview;
      pre.dataset.kind = preview?.kind ?? "";
      pre.replaceChildren(...(preview ? previewLines(preview) : []));
      pick("#approval-more").hidden = !preview?.truncated;
      pick("#approval-size").textContent = size ? t("approval.size", { size }) : "";
      const notes = (model.notes ?? []).map((note) => el("li", {}, note));
      pick("#approval-notes").replaceChildren(...notes);
      pick("#approval-notes").hidden = notes.length === 0;
      // Two answers (ADR 0941): Allow, recommended, which answers the longest the core offers, and
      // Deny. The line over them says how long Allow lasts for this call.
      pick("#approval-lasts").textContent = lasts;
      drawSame(card, model.same ?? [], t, (id) => actions.open?.(id));
      pick("#approval-waiting").textContent =
        model.waiting > 0 ? t("waiting", { count: model.waiting }) : "";
      card.hidden = false;
      // Deny takes focus on a new card, so a stray Enter never allows anything.
      const key = `${model.kind}:${model.approvalId}`;
      if (key !== shownCard) {
        pick("[data-answer=deny]").focus();
        arm(card);
      }
      shownCard = key;
    },

    /** `text`, and with `act` a button after it (Undo, SH-13). @param {string} text @param {{ label: string, run(): void }} [act] */
    status(text, act) {
      status.textContent = text;
      if (!act) return;
      const undo = el(
        "button",
        { type: "button", className: "desk-btn desk-btn-quiet" },
        act.label,
      );
      undo.addEventListener("click", () => {
        status.textContent = "";
        act.run();
      });
      status.append(" ", undo);
    },
  };
  return api;
}
