/**
 * Her spoken turn as the desk's own page shows it (ADR 0871): what `Hud` makes of the turn for the
 * HUD over other apps, by the same rules, but whatever Listening and `desk.eris.hud` say, since
 * the desk's page is hers. Her seat at the top centre says it (`shell/Seat.ts`), and goes back to
 * how the work stands once the turn's view is null. One per desk, whichever part comes first.
 */
import type { HudRing, HudView } from "./hud";

export interface DeskTurn {
  /** The turn now; null at rest or once its line stayed its time. */
  view(): HudView | null;
  set(view: HudView | null): void;
  watch(listener: () => void): () => void;
}

/** The tones of a turn the seat shows; the island's own rings at rest are no turn. */
export type TurnTone = Extract<
  HudRing,
  "listening" | "thinking" | "speaking" | "done" | "working" | "asking" | "problem"
>;

const TONES = new Set<HudRing>([
  "listening",
  "thinking",
  "speaking",
  "done",
  "working",
  "asking",
  "problem",
]);

function deskTurn(): DeskTurn {
  let now: HudView | null = null;
  let key = "null";
  const listeners = new Set<() => void>();
  return {
    view: () => now,
    set(view) {
      const next = JSON.stringify(view);
      if (next === key) return;
      key = next;
      now = view;
      for (const listener of [...listeners]) listener();
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const turns = new WeakMap<object, DeskTurn>();
/** The turn the desk with `store` shows. */
export function turnFor(store: object): DeskTurn {
  const known = turns.get(store);
  if (known) return known;
  const turn = deskTurn();
  turns.set(store, turn);
  return turn;
}

/** The newest line two Erises said, with who said it (ADR 0963), else what the two do. */
function saidOf({ subtitles, state }: HudView): string {
  const last = subtitles?.lines.at(-1);
  return last ? [last.who, last.text].filter(Boolean).join(" · ") : (state ?? "");
}

/**
 * What her seat says of `view`, with the desk's words for listening and thinking: the words she
 * hears; while she thinks how far along she is, else what she does behind, else the words she
 * took; her line once she speaks, answers, asks or fails, else a numbered list's choices. Null
 * when there is no turn or nothing to say, and the seat says how the work stands.
 */
export function turnLine(
  view: HudView | null,
  words: { listening: string; thinking: string },
): { turn: TurnTone; line: string } | null {
  if (!view || !TONES.has(view.ring)) return null;
  const turn = view.ring as TurnTone;
  const choices = view.choices.map((choice, i) => `${i + 1} ${choice}`).join(" · ");
  const line =
    turn === "listening"
      ? view.heard || words.listening
      : turn === "thinking"
        ? view.progress?.text || view.behind?.text || view.heard || words.thinking
        : view.line || saidOf(view) || (turn === "speaking" ? view.heard : choices);
  return line ? { turn, line } : null;
}
