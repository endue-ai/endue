/**
 * Her HUD over other apps (ADR 0604): while the person works elsewhere with Listening on, a small
 * window of the shell shows what her spoken turn does, so they need not open the desk to see it.
 * This is what it shows and when: it hides at rest, shows when her ear opens for a turn, with the
 * words heard so far, while she thinks and speaks, and through the follow-up window (ADR 0601); a
 * result stays `LINGER_MS` (a line waiting for a yes or a number, `ASKING_MS`), then it hides on its
 * own timer, since no frame may come. Hands-free use's numbered list shows as choices, and a choice
 * picked on the HUD is heard as its number. Her promises (ADR 0650) show on it too, with Listening
 * off as well, unless `desk.eris.hud` is off: the timers that run, counted down by the page, and the
 * card of a promise told while her voice was held. While she thinks, how far along she is shows
 * under her line (JV-25, ADR 0670). While her teaching marks stay on the screen it shows how many,
 * with Clear (ADR 0787), as her promises do. When she answers on the screen only (ADR 0788) her
 * line stays as long as it takes to read, `READING_MS` a character (under 10 s). While she works in an app behind
 * the person's, it says so, with a picture of that window while it is covered (ADR 0830). The shell draws it, keeps it out
 * of the desk's way (hidden while the desk has the focus) and remembers where the person put it.
 * With `desk.eris.island` on it stays at rest (ADR 0832, `island.ts`), and a press opens the desk.
 */
import { type IslandDeps, restView } from "./island";
import type { TalkPhase } from "./talk";
import type { HandsFreeHeard } from "./talk-types";

type Mark = NonNullable<HandsFreeHeard["mark"]>;

export const HUD_SETTING = "desk.eris.hud";
/** Puts the HUD back at the top centre of its display. */
export const HUD_RESET = "desk.eris.hud.reset";
/** How long a result stays after her turn ended. */
export const LINGER_MS = 3000;
/** How long a line waiting for the person's yes or number stays. */
export const ASKING_MS = 20_000;
/** In text only, how long each character of her line (at most `MAX_LINE`) stays (ADR 0788). */
export const READING_MS = 70;
const MAX_CHOICES = 6;
const MAX_LINE = 140;

export type HudRing =
  | "listening"
  | "thinking"
  | "speaking"
  | Mark
  | "timer"
  | "due"
  | "marks"
  | "rest";

/** A timer the page counts down: its name, when it ends and its length (ms). */
export interface HudTimerView {
  label: string;
  at: number;
  length: number;
}

/**
 * What the HUD shows: `follow` is the follow-up window's milliseconds as it opened, 0 for none;
 * `timers`, when any run; `progress`, how far along her task is while she thinks, with its
 * percentage when known; `marks`, how many of her teaching marks stay on the screen; `behind`, while
 * she thinks and works in an app behind the person's, its line and a picture of its window; `rest`,
 * the island at rest (ADR 0832), which a press opens the desk from, with how many questions wait.
 */
export interface HudView {
  ring: HudRing;
  heard: string;
  line: string;
  follow: number;
  choices: string[];
  lang: string;
  progress?: { text: string; percent?: number };
  behind?: { text: string; picture?: string };
  timers?: HudTimerView[];
  marks?: number;
  rest?: true;
  waiting?: number;
}

/** Her promises, as the HUD reads them (`promise/hub.ts`). */
export interface HudPromises {
  timers(): readonly HudTimerView[];
  card(now: number): { line: string; until: number } | undefined;
}

/**
 * What the person did on the HUD: picked choice `n` (from 1), closed it, cleared the marks, or
 * pressed her to open the desk, `from` where she stood in the desk's page (ADR 0832).
 */
export type HudAct =
  | { act: "pick"; n: number }
  | { act: "close" }
  | { act: "unmark" }
  | { act: "open"; from?: { x: number; y: number } };

/** The shell's HUD; hosts without windows over other apps leave it out. */
export interface HudHost {
  /** Show `view` over other apps; null hides it. */
  show(view: HudView | null): void;
  /** Put it back at the top centre of its display, forgetting where it was left. */
  reset(): void;
  acts(listener: (act: HudAct) => void): () => void;
}

export interface HudDeps {
  host?: HudHost;
  /** Listening is on and `desk.eris.hud` is not off. */
  on(): boolean;
  lang(): string;
  clock: { now(): number; after(ms: number, callback: () => void): () => void };
  /** Hear a choice picked on the HUD as its number said. */
  hear?(n: number): Promise<HandsFreeHeard | undefined>;
  /** Show what a picked choice ended with, as a heard line's. */
  shown?(line: string, mark: Mark): void;
  /** The follow-up window's length in milliseconds (`desk.eris.follow-up`). */
  windowMs?(): number;
  /** Her promises' timers and card. */
  promises?: HudPromises;
  /** `desk.eris.hud` is not off: her promises show with Listening off too. */
  allowed?(): boolean;
  /** How many teaching marks stay on the screen, and clearing them (ADR 0787). */
  marks?(): number;
  unmark?(): void;
  /** She answers on the screen only: her line stays long enough to read (ADR 0788). */
  reading?(): boolean;
  /** Her work in an app behind the person's, in words, with its window's picture (ADR 0830). */
  behind?(): { text: string; picture?: string } | undefined;
  /** What she shows at rest over other apps (ADR 0832); without it the HUD hides at rest. */
  island?: IslandDeps;
}

const ACTIVE = new Set<TalkPhase>(["thinking", "speaking"]);

/** One line of at most `MAX_LINE` characters. */
const oneLine = (text: string) => {
  const line =
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
};

export class Hud {
  readonly #deps: HudDeps;
  #phase: TalkPhase = "off";
  /** Her ear opened for a turn the person started, not for the next line of hands-free use. */
  #awake = false;
  #heard = "";
  #line = "";
  #mark: Mark | undefined;
  #choices: string[] = [];
  #follow = 0;
  #until = 0;
  #closed = false;
  #sent = "";
  #progress: HudView["progress"] | undefined;
  #timer: (() => void) | undefined;
  #cardTimer: (() => void) | undefined;
  #card = "";
  readonly #off: (() => void) | undefined;

  constructor(deps: HudDeps) {
    this.#deps = deps;
    this.#off = deps.host?.acts((act) => this.act(act));
  }

  /** Her spoken turn's phase now, and the share of the follow-up window left (1 to 0, or null). */
  tick(phase: TalkPhase, followLeft: number | null): void {
    const was = this.#phase;
    if (phase !== was) {
      this.#phase = phase;
      if (phase === "off") this.#awake = false;
      if (ACTIVE.has(was) && !ACTIVE.has(phase)) this.#linger(this.#rest());
    }
    const left = followLeft ?? 0;
    if (left <= 0) this.#follow = 0;
    else if (this.#follow === 0) this.#follow = Math.round(left * (this.#deps.windowMs?.() ?? 0));
    this.#push();
  }

  /** Her ear opened for a turn the person started: her name, a click, her shortcut (ADR 0602). */
  woke(): void {
    this.#awake = true;
    this.#closed = false;
    this.#heard = "";
    this.#line = "";
    this.#mark = undefined;
    this.#choices = [];
    this.#push();
  }

  hearing(words: string): void {
    this.#heard = words.trim();
    if (this.#heard) {
      this.#line = "";
      this.#mark = undefined;
      this.#choices = [];
    }
    this.#push();
  }

  /** The one line and mark a heard line ended with. */
  shown(line: string, mark: Mark): void {
    this.#heard = "";
    this.#line = oneLine(line);
    this.#mark = mark;
    this.#awake = false;
    this.#linger(mark === "asking" ? ASKING_MS : this.#rest());
    this.#push();
  }

  /** Her reply's line, or her failed turn's sentence. */
  said(text: string, problem = false): void {
    this.#heard = "";
    this.#line = oneLine(text);
    this.#mark = problem ? "problem" : "done";
    this.#awake = false;
    this.#linger(this.#rest());
    this.#push();
  }

  /** How far along her task is; null when nothing is known. Shown while she thinks. */
  progress(view: HudView["progress"] | null): void {
    this.#progress = view ? { ...view, text: oneLine(view.text) } : undefined;
    this.#push();
  }

  /** Hands-free use's numbered list (voice.list). */
  choices(items: readonly string[]): void {
    this.#choices = items.slice(0, MAX_CHOICES).map(oneLine);
    this.#linger(ASKING_MS);
    this.#push();
  }

  act(act: HudAct): void {
    // The desk opening is the shell's and the page's own (`shell/bloom.ts`).
    if (act.act === "open") return;
    if (act.act === "unmark") {
      this.#deps.unmark?.();
      return;
    }
    if (act.act === "close") {
      this.#closed = true;
      this.#push();
      return;
    }
    const { hear, shown } = this.#deps;
    void hear?.(act.n).then(
      (made) => {
        if (made?.heard === "shown" && made.line && made.mark) shown?.(made.line, made.mark);
      },
      () => {},
    );
  }

  /** Listening, the setting or the marks on the screen changed. */
  refresh(): void {
    this.#push();
  }

  /** Her promises changed: a timer started or ended, or a card came, which opens a closed HUD. */
  promises(): void {
    const { clock, promises } = this.#deps;
    const card = promises?.card(clock.now());
    const key = card ? `${card.until}:${card.line}` : "";
    if (card && key !== this.#card) {
      this.#closed = false;
      this.#cardTimer?.();
      this.#cardTimer = clock.after(card.until - clock.now() + 1, () => {
        this.#cardTimer = undefined;
        this.#push();
      });
    }
    this.#card = key;
    this.#push();
  }

  view(): HudView | null {
    const { host, lang, clock, promises, island } = this.#deps;
    if (!host) return null;
    // Closed, it goes back to rest where she rests over other apps, and hides elsewhere.
    if (this.#closed) return restView(island, lang());
    const shown = this.#deps.allowed?.() === true && promises !== undefined;
    const timers = shown
      ? promises.timers().map(({ label, at, length }) => ({ label, at, length }))
      : [];
    const card = shown ? promises.card(clock.now()) : undefined;
    const marks = this.#deps.allowed?.() === true ? (this.#deps.marks?.() ?? 0) : 0;
    const extra = {
      ...(timers.length > 0 ? { timers } : {}),
      ...(marks > 0 ? { marks } : {}),
    };
    const turn = this.#turn();
    if (turn) return { ...turn, ...extra };
    if (timers.length === 0 && !card && marks === 0) return restView(island, lang());
    return {
      ring: card ? "due" : timers.length > 0 ? "timer" : "marks",
      heard: "",
      line: card ? oneLine(card.line) : "",
      follow: 0,
      choices: [],
      lang: lang(),
      ...extra,
    };
  }

  /** What her spoken turn shows, while Listening is on. */
  #turn(): HudView | null {
    const { on, lang, clock } = this.#deps;
    if (!on()) return null;
    const phase = this.#phase;
    const listening =
      phase === "listening" && (this.#awake || this.#heard !== "" || this.#follow > 0);
    const kept = clock.now() < this.#until;
    if (!ACTIVE.has(phase) && !listening && !kept) return null;
    const ring: HudRing =
      phase === "thinking" || phase === "speaking"
        ? phase
        : listening
          ? "listening"
          : (this.#mark ?? (this.#choices.length > 0 ? "asking" : "done"));
    const progress = phase === "thinking" ? this.#progress : undefined;
    const seen = phase === "thinking" ? this.#deps.behind?.() : undefined;
    const behind = seen && { ...seen, text: oneLine(seen.text) };
    return {
      ring,
      heard: this.#heard,
      line: this.#line,
      follow: phase === "listening" ? this.#follow : 0,
      choices: [...this.#choices],
      lang: lang(),
      ...(progress ? { progress } : {}),
      ...(behind ? { behind } : {}),
    };
  }

  dispose(): void {
    this.#timer?.();
    this.#cardTimer?.();
    this.#off?.();
  }

  /** Keep what shows for `ms`, then look again: no frame may come to hide it. */
  /** How long her line stays once her turn ended: `LINGER_MS`, or time to read it in text only. */
  #rest(): number {
    if (!this.#deps.reading?.()) return LINGER_MS;
    return Math.max(LINGER_MS, this.#line.length * READING_MS);
  }

  #linger(ms: number): void {
    const { clock, host } = this.#deps;
    if (!host) return;
    this.#until = Math.max(this.#until, clock.now() + ms);
    this.#timer?.();
    this.#timer = clock.after(this.#until - clock.now() + 1, () => {
      this.#timer = undefined;
      this.#push();
    });
  }

  #push(): void {
    const view = this.view();
    const text = JSON.stringify(view);
    if (text === this.#sent) return;
    // The first word is a hide: a HUD the shell never showed needs none.
    if (this.#sent === "" && view === null) {
      this.#sent = text;
      return;
    }
    this.#sent = text;
    this.#deps.host?.show(view);
  }
}

type Lines = {
  hearing(words: string): void;
  shown(line: string, mark: Mark): void;
  say(line: string): boolean;
  fail(line: string, ...rest: never[]): void;
};

/** `said`, whose lines reach `hud` as well. */
export function withHud<T extends Lines>(said: T, hud: Hud): T {
  return {
    ...said,
    hearing: (words: string) => {
      said.hearing(words);
      hud.hearing(words);
    },
    shown: (line: string, mark: Mark) => {
      said.shown(line, mark);
      hud.shown(line, mark);
    },
    say: (line: string) => {
      const kept = said.say(line);
      hud.said(line);
      return kept;
    },
    fail: (line: string, ...rest: never[]) => {
      said.fail(line, ...rest);
      hud.said(line, true);
    },
  };
}
