/**
 * Her words on the desk, readable whole wherever she floats (issue 161 findings 6 and 12, issue 158
 * finding 14). A card under her, or above her when there is more room there, inside the desk with
 * 16 px to spare: a short line is soul text and leaves with it; a long one is kept as text, wrapped
 * and scrolling, until the person closes it (its button, Escape) or she says something else. "Show
 * what Eris said" (`desk.eris.said`) opens her conversations in the Eris app at the one she goes on
 * in, as the core keeps it (ADR 0506, ADR 0575): the card keeps no lines of its own. The card is one
 * of the page's overlays (`popover`), so the compositor draws it above every window and it takes its
 * own presses (ADR 0160, ADR 0166).
 */

import type { BrainTurnReason } from "../bridge/types";
import { withoutParts } from "../eris-answer/inline";
import type { ShellCtx } from "../shell/context";
import { attr, h, listen } from "../shell/dom";
import { icon } from "../shell/icons";
import { labelled } from "../shell/words";
import { erisText } from "./copy";
import { prose } from "./prose";
import type { HandsFreeHeard } from "./talk";
import type { TurnCard } from "./turn-card";

/** A line longer than this, or of more than one line, is kept in the card as text. */
export const KEEP_CHARS = 60;
export const SAID = "desk.eris.said";
/** The Eris app, whose Conversations tab shows what she said (`endue.eris.conversations`). */
const ERIS_APP = "endue.eris";
/** Her frames call `update`, so it writes only what changed: a write each frame never let her rest. */
const hide = (el: Element, hidden: boolean) => attr(el, "hidden", hidden ? "" : null);
const MARGIN = 16;
const GAP = 12;
const WIDTH = 480;
/** Below her unless less than this is left there and more above. */
const ROOM = 120;

export const isLong = (text: string): boolean => {
  const line = text.trim();
  return line.length > KEEP_CHARS || line.includes("\n");
};

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Placed {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
}

/** What the card keeps clear of (FT-06): the field in use, the talk line, and whether she rests in it. */
export interface Avoid {
  field?: Box | null;
  line?: Box | null;
  /** She rests in the talk line (ADR 0254): the card opens from the line. */
  resting?: boolean;
}

/** How tall the card is reckoned when it is checked against what it must not cover. */
const TALL = 240;
/** The narrowest the card goes beside her. */
const NARROW = 280;

const meets = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The box a placement takes on a desk `height` tall, reckoned `TALL` at most. */
function boxOf(p: Placed, height: number): Box {
  const tall = Math.min(TALL, p.maxHeight);
  const y = p.top ?? height - (p.bottom ?? 0) - tall;
  return { x: p.left, y, width: p.width, height: tall };
}

/**
 * Where the card goes for her box on a desk of `size`: under her, else above her, else beside her,
 * else over the talk line and the question on it, the first that leaves `avoid`'s field and talk line
 * uncovered; while she rests in the talk line,
 * from the line, above it or, when the line is high, below it.
 */
export function placeSaid(
  eris: Box,
  size: { width: number; height: number },
  avoid: Avoid = {},
): Placed {
  const width = Math.max(0, Math.min(WIDTH, size.width - 2 * MARGIN));
  const leftOf = (centre: number) =>
    Math.round(Math.max(MARGIN, Math.min(centre - width / 2, size.width - MARGIN - width)));
  const below = (b: Box): Placed => {
    const top = b.y + b.height + GAP;
    return {
      left: leftOf(b.x + b.width / 2),
      top: Math.round(top),
      width,
      maxHeight: Math.max(0, Math.round(size.height - MARGIN - top)),
    };
  };
  const above = (b: Box): Placed => ({
    left: leftOf(b.x + b.width / 2),
    bottom: Math.round(size.height - b.y + GAP),
    width,
    maxHeight: Math.max(0, Math.round(b.y - GAP - MARGIN)),
  });
  const { line, field } = avoid;
  if (avoid.resting && line)
    return line.y + line.height / 2 < size.height / 2 ? below(line) : above(line);
  const under = below(eris);
  const over = above(eris);
  const roomBelow = under.maxHeight;
  const roomAbove = over.maxHeight;
  const legacy = roomBelow >= ROOM || roomBelow >= roomAbove ? under : over;
  const clear = [field, line].filter((b): b is Box => !!b);
  if (!clear.length) return legacy;
  const beside = (right: boolean): Placed | undefined => {
    const room = right ? size.width - MARGIN - (eris.x + eris.width + GAP) : eris.x - GAP - MARGIN;
    const w = Math.min(WIDTH, room);
    if (w < NARROW) return undefined;
    const left = right ? eris.x + eris.width + GAP : eris.x - GAP - w;
    const top = Math.max(MARGIN, Math.min(eris.y, size.height - MARGIN - TALL));
    return {
      left: Math.round(left),
      top: Math.round(top),
      width: Math.round(w),
      maxHeight: Math.round(size.height - MARGIN - top),
    };
  };
  const options = [under, over, beside(true), beside(false), line ? above(line) : undefined].filter(
    (p): p is Placed => p !== undefined && p.maxHeight >= ROOM,
  );
  return options.find((p) => !clear.some((b) => meets(boxOf(p, size.height), b))) ?? legacy;
}

export interface Said {
  readonly el: HTMLElement;
  /** Her new line; true when it is kept in the card as text (the soul text is for the others). */
  say(text: string): boolean;
  /**
   * A failed turn's sentence, kept as text with the command that fixes it (FT-01), and Try again
   * when `again` is given.
   */
  fail(text: string, reason: BrainTurnReason, again?: () => void): void;
  /** The person's words she heard so far, muted under her (FT-02); "" hides them. */
  hearing(words: string): void;
  /**
   * Hands-free: the one line a heard line ended with and its mark (ADR 0444). It stays until the
   * person's next words begin; a question that waits for them stays until the next line ends.
   */
  shown(line: string, mark: Mark): void;
  /**
   * A turn begins: what the last line left (a result that waited for an answer, a failure's
   * buttons, an answer kept as text) makes room, so Try again never starts a second turn beside it
   * and her turn's card holds the only answer (ER-01). `spoken`: the words she heard are this turn's;
   * a typed line clears them, for they were the line before it.
   */
  began(spoken?: boolean): void;
  /** Show the card while it keeps text or `soul` (a soul line is on screen). */
  update(soul: boolean): void;
  place(eris: Box, size: { width: number; height: number }, avoid?: Avoid): void;
  /** The text the card keeps now, for her label. */
  kept(): string;
  dispose(): void;
}

/** What a failed turn's card offers, by reason: a command that exists, and its words. */
export const FIXES: Partial<
  Record<BrainTurnReason, { command: string; label: "chooseBrain" | "signIn" }>
> = {
  no_brain: { command: "desk.eris.model", label: "chooseBrain" },
  signed_out: { command: "desk.account.sign-in", label: "signIn" },
};

/**
 * Her card in `root`, with the soul text `soul` and, when given, the card of her turn in flight
 * (`turn-card.ts`, FT-06): while that card shows, her answer is in it, not kept again as text.
 */
type Mark = NonNullable<HandsFreeHeard["mark"]>;

/** Each mark's words, read after the line. */
const MARK_KEY = {
  done: "heard.done",
  working: "heard.working",
  asking: "heard.asking",
  problem: "heard.problem",
} as const;

export function mountSaid(
  root: HTMLElement,
  ctx: ShellCtx,
  soul: HTMLElement,
  turn?: TurnCard,
): Said {
  const tr = (key: "label" | "close" | "title" | "noApp" | "chooseBrain" | "signIn" | "again") =>
    erisText(ctx.store.get().lang, `said.${key}`);
  const markWord = (mark: Mark) => erisText(ctx.store.get().lang, MARK_KEY[mark]);
  const text = h("div", { class: "eris-said-text eris-prose", hidden: true });
  const close = h(
    "button",
    {
      class: "icon-button eris-said-close",
      type: "button",
      hidden: true,
      onClick: () => closeAll(),
    },
    icon("close", 16),
  );
  const fixes = h("div", { class: "eris-said-fixes", hidden: true });
  const heard = h("p", { class: "eris-said-heard", "aria-live": "polite", hidden: true });
  // What a heard line did, with its mark after the words (status is a sentence, then a mark).
  const resultText = h("span", { class: "eris-said-shown-text" });
  const resultMark = h("span", { class: "eris-said-shown-mark" });
  const result = h(
    "p",
    { class: "eris-said-shown", role: "status", hidden: true },
    resultText,
    resultMark,
  );
  const el = h(
    "section",
    { class: "popover eris-said", hidden: true },
    result,
    heard,
    soul,
    text,
    fixes,
    close,
  );
  // Her answers show in her answer place under her seat (ADR 0875), not in this card.
  root.append(el);
  let kept: string[] | null = null;
  let showing = false;
  let placed = "";
  /** The words she heard are her turn's line: once its card shows, its "Heard" line says them. */
  let ofTurn = false;

  const update = (soulShown: boolean) => {
    showing = soulShown;
    const card = turn?.showing() ?? false;
    // The turn's card is in her card only while it shows, after the words she heard.
    if (turn && card !== turn.el.isConnected) {
      if (card) heard.after(turn.el);
      else turn.el.remove();
    }
    // The words show once (ER-01): here until the card shows, then in its first line. Words she
    // hears after it, the next line as it comes, show here again.
    hide(heard, !heard.textContent?.trim() || (card && ofTurn));
    const open = card;
    hide(el, !kept && !soulShown && !!heard.hidden && !!result.hidden && !open);
    hide(close, !kept && !open && !!result.hidden);
  };
  /** Keep `next` as text, read from its start. */
  const keep = (next: string[] | null) => {
    kept = next;
    fixes.hidden = true;
    fixes.replaceChildren();
    text.hidden = !next;
    // A part among her words is in her answer place; as a line of text it would be its code.
    text.replaceChildren(...(next ?? []).flatMap((line) => prose(document, withoutParts(line))));
    update(showing);
    text.scrollTop = 0;
  };
  /** The person closed her card: its text and the turn's card. */
  const closeAll = () => {
    turn?.close();
    clearResult();
    keep(null);
  };
  const clearResult = () => {
    result.hidden = true;
    delete result.dataset.mark;
  };
  // A shell context without commands (a test's) keeps her card all the same.
  const commands = ctx.runtime?.commands;
  /** Her conversations, where the core keeps them: the Eris app's window, at the current one. */
  const recall = async () => {
    keep(null);
    try {
      await commands?.run("desk.apps.open", { app: ERIS_APP });
      await commands?.run(`${ERIS_APP}.conversations`, { conversation: "current" });
    } catch {
      keep([tr("noApp")]);
    }
  };

  const offs = [
    // In the desk's language, which may come after the card was made (issue 1680).
    labelled(ctx, el, () => tr("label")),
    labelled(ctx, close, () => tr("close"), { title: true }),
    listen(el, "keydown", (e) => {
      const k = e as KeyboardEvent;
      const open = turn?.showing();
      if (k.key !== "Escape" || (!kept && !open && result.hidden)) return;
      k.preventDefault();
      k.stopPropagation();
      closeAll();
    }),
  ];
  if (commands)
    offs.push(
      commands.define(SAID, {
        title: () => tr("title"),
        owner: "desk",
        keywords: ["eris", "said", "answer", "again", "last", "history", "에리스", "답", "말"],
        run: () => recall(),
      }),
    );

  return {
    el,
    say(line) {
      const said = line.trim();
      // Her answer is in the turn's card while it shows; the soul text is not for it either.
      if (turn?.showing()) {
        keep(null);
        return true;
      }
      const long = isLong(said);
      keep(long ? [said] : null);
      return long;
    },
    fail(line, reason, again) {
      const said = line.trim();
      keep([said]);
      const fix = FIXES[reason];
      const button = (label: string, data: string, run: () => void) =>
        h(
          "button",
          {
            class: "btn btn-outline",
            type: "button",
            "data-fix": data,
            onClick: () => {
              keep(null);
              run();
            },
          },
          label,
        );
      if (fix)
        fixes.append(
          button(tr(fix.label), reason, () => void ctx.runtime?.commands.run(fix.command)),
        );
      if (again) fixes.append(button(tr("again"), "again", again));
      fixes.hidden = fixes.childElementCount === 0;
    },
    hearing(words) {
      const line = words.trim();
      // The person speaks again: what the last line did makes room, unless it asks them something.
      if (line && !result.hidden && result.dataset.mark !== "asking") clearResult();
      // She listens anew: what she hears now is the next line, not the last turn's.
      if (!line) ofTurn = false;
      if (heard.textContent === line) return update(showing);
      heard.textContent = line;
      update(showing);
    },
    shown(line, mark) {
      const said = line.trim();
      if (!said) return;
      const word = markWord(mark);
      resultText.textContent = said;
      resultMark.replaceChildren(
        mark === "done" ? icon("check", 14) : h("span", { class: "eris-said-dot" }),
        h("span", { class: "sr-only" }, word),
      );
      result.dataset.mark = mark;
      result.hidden = false;
      update(showing);
    },
    began(spoken = false) {
      clearResult();
      if (!spoken) heard.textContent = "";
      ofTurn = spoken;
      keep(null);
    },
    update,
    place(eris, size, avoid) {
      const p = placeSaid(eris, size, avoid);
      const key = JSON.stringify(p);
      if (key === placed) return;
      placed = key;
      el.style.left = `${p.left}px`;
      el.style.width = `${p.width}px`;
      el.style.maxHeight = `${p.maxHeight}px`;
      el.style.top = p.top === undefined ? "" : `${p.top}px`;
      el.style.bottom = p.bottom === undefined ? "" : `${p.bottom}px`;
    },
    kept: () => kept?.join("\n\n") ?? "",
    dispose() {
      for (const off of offs) off();
      el.remove();
    },
  };
}
