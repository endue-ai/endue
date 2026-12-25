/**
 * Her HUD over other apps (ADR 0604): while the person works elsewhere with Listening on, a small
 * window of the shell shows what her spoken turn does. What it shows and when: it hides at rest,
 * shows when her ear opens for a turn, with the words heard so far, while she thinks and speaks,
 * and through the follow-up window (ADR 0601); a result stays `LINGER_MS` (a line waiting for a yes
 * or a number, `ASKING_MS`), then it hides on its own timer, since no frame may come. Hands-free
 * use's numbered list shows as choices, and a choice picked on the HUD is heard as its number. Her
 * promises (ADR 0650) show on it too, with Listening off as well, unless `desk.eris.hud` is off:
 * the timers that run, counted down by the page, and the card of a promise told while her voice
 * was held. While she thinks, how far along she is shows under her line (JV-25, ADR 0670). While
 * her teaching marks stay on the screen it shows how many, with Clear (ADR 0787). When she answers on the screen only (ADR 0788) her
 * line stays as long as it takes to read, `READING_MS` a character (under 10 s). While she works in
 * an app behind the person's, it says so, with that window's picture while it is covered (ADR 0830).
 * Live subtitles (ADR 0850) show on it too, with Listening off as well, while they run.
 * The shell draws it hung from the top of the display, hidden while the desk has the focus. With
 * `desk.eris.island` on it stays at rest (ADR 0832) and every view carries its side (ADR 0846).
 * A request from away (`far`, ADR 0960) shows for a moment as it comes, is asked about and ends.
 * The desk's own page hears her turn by the same rules, whatever Listening and the setting say,
 * for her seat (`desk`, ADR 0871).
 */
import type { FarView } from "./far";
import type { HudDeps } from "./hud-deps";
import type { HudAct } from "./hud-host";
import type { HudSubtitles } from "./hud-subtitles";
import { ANSWER_MS, oneLine, TypedLines } from "./hud-typed";
import type { HudRing, HudView, HudMark as Mark } from "./hud-view";
import { endedRing } from "./hud-view";
import { restView, withSide } from "./island";
import type { TalkPhase } from "./talk";

export const HUD_SETTING = "desk.eris.hud";
/** How long a result stays after her turn ended. */
export const LINGER_MS = 3000;
/** How long a line waiting for the person's yes or number stays. */
export const ASKING_MS = 20_000;
/** In text only, how long each character of her line (at most `MAX_LINE`) stays (ADR 0788). */
export const READING_MS = 70;
/** How long her words stay while what they leave, a payment, waits for a press of the person's. */
export const THEIRS_MS = 60_000;
const MAX_CHOICES = 6;

export type { HudDeps, HudPromises } from "./hud-deps";
export type { HudAct, HudHost } from "./hud-host";
export { withHud } from "./hud-lines";
export type { HudSubtitleLine, HudSubtitles } from "./hud-subtitles";
export type { HudRing, HudTimerView, HudView } from "./hud-view";

const ACTIVE = new Set<TalkPhase>(["thinking", "speaking"]);

/** What came from away as a view of its own, in place of her turn. */
function farView({ desk: _, open: __, ...view }: FarView, lang: string): HudView {
  return { heard: "", follow: 0, choices: [], lang, ...view, line: oneLine(view.line) };
}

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
  #deskSent = "null";
  #progress: HudView["progress"] | undefined;
  #timer: (() => void) | undefined;
  #cardTimer: (() => void) | undefined;
  #card = "";
  #subtitles: HudSubtitles | undefined;
  readonly #typed = new TypedLines();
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
    this.#anew();
    this.#push();
  }

  /** Nothing said or heard yet, and shown again when it was closed. */
  #anew(): void {
    this.#closed = false;
    this.#heard = "";
    this.#line = "";
    this.#mark = undefined;
    this.#choices = [];
    this.#typed.forget();
  }

  hearing(words: string): void {
    this.#heard = words.trim();
    if (this.#heard) {
      this.#typed.forget();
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
    this.#typed.said(line);
    this.#linger(mark === "asking" ? ASKING_MS : this.#rest());
    this.#push();
  }

  /** Her reply's line, or her failed turn's sentence. */
  said(text: string, problem = false): void {
    this.#heard = "";
    this.#line = oneLine(text);
    this.#mark = problem ? "problem" : "done";
    this.#awake = false;
    this.#typed.said(text);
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
    const { hear, shown, begin, say, unmark, listen } = this.#deps;
    if (act.act === "unmark") unmark?.();
    else if (act.act === "listen") listen?.();
    else if (act.act === "type") begin?.();
    else if (act.act === "close") {
      this.#closed = true;
      this.#deps.far?.clear();
      this.#push();
    } else if (act.act === "say" || act.act === "answer") {
      const text = act.act === "say" ? act.text.trim() : this.#deps.answer?.(act.id, act.yes);
      if (!say || !text) return;
      this.#anew();
      this.#until = 0;
      this.#typed.ask(text, say, () => this.#push());
      this.#push();
    } else if (act.act === "pick" && this.#deps.far?.view()?.open) {
      this.#deps.far.view()?.open?.();
    } else if (act.act === "pick" && this.#deps.choice?.(act.n)) {
      this.act({ act: "say", text: this.#deps.choice(act.n) ?? "" });
    } else if (act.act === "pick") {
      void hear?.(act.n).then(
        (made) => {
          if (made?.heard === "shown" && made.line && made.mark) shown?.(made.line, made.mark);
        },
        () => {},
      );
    }
    // The desk opening ("open") is the shell's and the page's own (`shell/bloom.ts`).
  }

  /** Listening, the setting or the marks on the screen changed. */
  refresh(): void {
    this.#push();
  }

  /** Live subtitles now, or null once they end or hide (ADR 0850); new ones open a closed HUD. */
  subtitles(view: HudSubtitles | null): void {
    if (view && !this.#subtitles) this.#closed = false;
    this.#subtitles = view ?? undefined;
    this.#push();
  }

  /** Her promises changed: a timer started or ended, or a card came, which opens a closed HUD. */
  promises(): void {
    const { clock, promises } = this.#deps;
    const card = promises?.card(clock.now());
    const key = card ? `${card.until}:${card.line}` : "";
    if (card && key !== this.#card) {
      this.#closed = false;
      // What got done since her last words shows in their place (ADR 0954).
      if (card.done && !ACTIVE.has(this.#phase)) this.#until = 0;
      this.#cardTimer?.();
      this.#cardTimer = clock.after(card.until - clock.now() + 1, () => {
        this.#cardTimer = undefined;
        this.#push();
      });
    }
    this.#card = key;
    this.#push();
  }

  /** What it shows now, with the island's side, and the buttons for her question in front: at
   * rest the island then says the question itself, not that one waits. A question of its own kind
   * (ADR 0951) says it through her turn too, and counts down in its place. */
  view(): HudView | null {
    const far = this.#far();
    if (far) return withSide(far, this.#deps.island);
    const view = withSide(this.#shown(), this.#deps.island);
    const asking = view && this.#deps.asking?.();
    if (!view || !asking) return view;
    const { line, ...shown } = asking;
    const ring = shown.countdown ? "working" : view.ring;
    return { ...view, ...shown, ring, ...(view.rest || shown.state ? { line } : {}) };
  }

  /** A request from away came, was asked about there or ended: that alone, for its moment. What is
   * asked of a person at the desk comes before what two Erises say (ADR 0963). */
  #far(): HudView | undefined {
    const { host, far, lang, allowed, asking } = this.#deps;
    const view = host && allowed?.() === true ? far?.view() : undefined;
    if (!view || (view.desk && asking?.())) return undefined;
    return farView(view, lang());
  }

  #shown(): HudView | null {
    const { host, lang, clock, promises } = this.#deps;
    if (!host) return null;
    // Closed, it goes back to rest where she rests over other apps, and hides elsewhere.
    if (this.#closed) return this.#resting();
    const shown = this.#deps.allowed?.() === true && promises !== undefined;
    const timers = shown
      ? promises.timers().map(({ label, at, length }) => ({ label, at, length }))
      : [];
    const card = shown ? promises.card(clock.now()) : undefined;
    const marks = this.#deps.allowed?.() === true ? (this.#deps.marks?.() ?? 0) : 0;
    const subtitles = this.#subtitles;
    const { work, ...lines } = subtitles ?? { lines: [], app: "" };
    const extra = {
      ...(timers.length > 0 ? { timers } : {}),
      ...(marks > 0 ? { marks } : {}),
      ...(subtitles ? { subtitles: lines } : {}),
      ...(work?.length ? { work } : {}),
    };
    const turn = this.#turn(true);
    if (turn) return { ...turn, ...extra };
    if (timers.length === 0 && !card && marks === 0 && !subtitles) return this.#resting();
    const rest = timers.length > 0 ? "timer" : marks > 0 ? "marks" : "subtitles";
    return {
      ring: card ? (card.done ? "done" : "due") : rest,
      heard: "",
      line: card ? oneLine(card.line) : "",
      follow: 0,
      choices: [],
      lang: lang(),
      ...extra,
    };
  }

  /** The island at rest, with a line typed on it that waits for her answer. */
  #resting(): HudView | null {
    const lang = this.#deps.lang();
    return this.#typed.over(restView(this.#deps.island, lang), lang);
  }

  /** What her turn shows: always to the desk's own page; over other apps (`gated`) while
   * Listening is on, and what answers a line typed there whatever it says, whole. */
  #turn(gated: boolean): HudView | null {
    const { on, lang, clock } = this.#deps;
    const typed = gated ? this.#typed.answer : "";
    if (gated && !on() && !typed) return null;
    const phase = this.#phase;
    const listening =
      phase === "listening" && (this.#awake || this.#heard !== "" || this.#follow > 0);
    const kept = clock.now() < this.#until;
    if (!ACTIVE.has(phase) && !listening && !kept) return null;
    const theirs = this.#deps.promises?.theirs === true;
    const ring: HudRing =
      phase === "thinking" || phase === "speaking"
        ? phase
        : listening
          ? "listening"
          : endedRing(this.#mark, this.#choices.length > 0, theirs);
    const progress = phase === "thinking" ? this.#progress : undefined;
    const seen = phase === "thinking" ? this.#deps.behind?.() : undefined;
    const behind = seen && { ...seen, text: oneLine(seen.text) };
    return {
      ring,
      heard: this.#heard,
      line: typed || this.#line,
      follow: phase === "listening" ? this.#follow : 0,
      choices: [...this.#choices],
      lang: lang(),
      ...(typed ? { typed: true } : {}),
      ...(theirs && ring === "asking" ? { theirs } : {}),
      ...(progress ? { progress } : {}),
      ...(behind ? { behind } : {}),
    };
  }

  dispose(): void {
    this.#timer?.();
    this.#cardTimer?.();
    this.#off?.();
    if (this.#deskSent !== "null") this.#deps.desk?.(null);
  }

  /** How long her line stays once her turn ended: `LINGER_MS`, or time to read it in text only
   * and where the line it answers was typed. */
  #rest(): number {
    const { answer } = this.#typed;
    if (this.#deps.promises?.theirs) return THEIRS_MS;
    if (answer) return Math.min(ANSWER_MS, Math.max(LINGER_MS, answer.length * READING_MS));
    if (!this.#deps.reading?.()) return LINGER_MS;
    return Math.max(LINGER_MS, this.#line.length * READING_MS);
  }

  /** Keep what shows for `ms`, then look again: no frame may come to hide it. */
  #linger(ms: number): void {
    const { clock, host, desk } = this.#deps;
    if (!host && !desk) return;
    this.#until = Math.max(this.#until, clock.now() + ms);
    this.#timer?.();
    this.#timer = clock.after(this.#until - clock.now() + 1, () => {
      this.#timer = undefined;
      this.#push();
    });
  }

  #push(): void {
    this.#toDesk();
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

  /** Her turn to the desk's own page, once each change. */
  #toDesk(): void {
    const { desk } = this.#deps;
    if (!desk) return;
    const { far, lang } = this.#deps;
    const away = far?.view();
    const turn = away?.desk ? farView(away, lang()) : this.#turn(false);
    const view = turn?.behind ? { ...turn, behind: { text: turn.behind.text } } : turn;
    const text = JSON.stringify(view);
    if (text === this.#deskSent) return;
    this.#deskSent = text;
    desk(view);
  }
}
