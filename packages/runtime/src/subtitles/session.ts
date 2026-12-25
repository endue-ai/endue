/**
 * One live subtitles session (ADR 0850): the core hears one app's sound line by line (audio.capture
 * with `app` and `transcribe.lines`), and the person's microphone too only when they asked
 * (`desk.eris.subtitles.mine`); each line is assembled (`lines.ts`), translated where the others
 * speak another language (`translate.ts`), and shown through her HUD under the app's window, except
 * while the screen is shared (`rule.ts`). What the person promises in their own lines is told as it
 * is heard (`promise-ear.ts`, ADR 0951), and what is being done about it shows under the lines. It ends when the person stops it, the app's sound ends, or
 * a meeting that held during it ends; then the transcript, in memory until then, makes her summary
 * (`ended`) and is forgotten.
 */
import type {
  AttentionState,
  AudioCaptureStartResult,
  BridgeClient,
  BridgeEvent,
  ComputerRect,
  Language,
} from "@endue-ai/bridge";
import type { HudSubtitleLine, HudSubtitles } from "../eris/hud";
import type { IslandWork } from "../eris/island-work";
import type { Answer, AskRequest } from "../propose/asker";
import { Lines, type Said } from "./lines";
import { PromiseEar } from "./promise-ear";
import { BEFORE, type CallPromise, type PromiseContext } from "./promises";
import { Shown, subtitlesShow } from "./rule";
import { Translator } from "./translate";

const SCOPE = { permission: "audio:capture" } as const;
/** With no words this long after the start, she says where the grant is. */
export const SILENT_MS = 30_000;
/** How long the end waits for the translations in flight. */
const DRAIN_MS = 8000;

/** Why a session could not start. */
export type Refusal = "none" | "unsupported" | "unheard" | "refused" | "failed";

/** What a session tells of the person's promises, and what is done about them. */
export interface SessionPromises {
  /** The other person's name, in a call of two: whose the app's voice then is. */
  other(): string | undefined;
  context(): PromiseContext;
  heard(promise: CallPromise): void;
  /** The rows under the subtitles: each promise and what is being done now. */
  rows(): IslandWork[];
  /** Hear each change of the rows. */
  watch(listener: () => void): () => void;
}

/** How a session ended, for her summary. */
export interface Ended {
  app: string;
  lines: readonly Said[];
}

type Room = {
  now(): AttentionState;
  watch(listener: (state: AttentionState) => void): () => void;
};

export interface SessionDeps {
  core: Pick<BridgeClient, "call" | "onEvent">;
  room?: Room;
  /** The desk's language, which subtitles show in. */
  lang(): Language;
  /** The language the others speak. */
  from(): Language;
  /** The person's own words too. */
  mine(): boolean;
  /** The person's names, to mark a question asked to them. */
  names(): readonly string[];
  ask(request: AskRequest): Promise<Answer>;
  /** What the HUD shows changed; null hides the subtitles. */
  show(view: HudSubtitles | null): void;
  /** No words came for `SILENT_MS`. */
  silent(app: string): void;
  ended(end: Ended): void;
  clock: { after(ms: number, run: () => void): () => void };
}

/** A line as the brain reads it before another: the person's own marked. */
const saidBy = (said: Said) => `${said.mine ? "(me) " : ""}${said.text ?? said.heard}`;

const refusalOf = (e: unknown): Refusal => {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  if (code === "not_found") return "none";
  // No app sound on this macOS, or no recogniser for the language: the core's words tell which.
  if (code === "unsupported") return /14\.2/u.test(message ?? "") ? "unsupported" : "unheard";
  if (code === "forbidden" || code === "permission_denied") return "refused";
  return "failed";
};

export class Session {
  readonly #deps: SessionDeps;
  readonly #lines: Lines;
  readonly #translated: boolean;
  readonly #shown = new Shown();
  readonly #translator: Translator;
  /** What hears the person's promises, once they let her (`listen`). */
  #ear: PromiseEar | undefined;
  #promises: SessionPromises | undefined;
  /** Each capture's line numbers, as the session numbers them in order of first sight. */
  readonly #seq = new Map<string, number>();
  #captures: string[] = [];
  #app = "";
  #pid: number | undefined;
  #window: ComputerRect | undefined;
  /** The microphone was asked for. */
  #mine = false;
  #next = 0;
  #heard = false;
  #met = false;
  #over = false;
  /** Its end was handed over: nothing it hears later shows. */
  #gone = false;
  readonly #offs: (() => void)[] = [];

  constructor(deps: SessionDeps) {
    this.#deps = deps;
    this.#translated = deps.from() !== deps.lang();
    this.#lines = new Lines({ translated: this.#translated, names: deps.names() });
    this.#translator = new Translator(
      {
        ask: (r) => deps.ask(r),
        from: deps.from,
        to: deps.lang,
        promises: () => this.#promises?.context(),
      },
      (n, text, promise) => {
        if (this.#gone) return;
        this.#lines.translated(n, text ?? this.#lines.heardOf(n));
        this.#ear?.take(promise);
        this.#push();
      },
    );
  }

  /** The app heard, once started. */
  app(): string {
    return this.#app;
  }

  /** The app's window over the desk as it began, where the two touch. */
  over(): ComputerRect | undefined {
    return this.#window;
  }

  /** The lines so far, the person's own marked. */
  said(): string[] {
    const other = this.#promises?.other();
    return this.#lines
      .transcript()
      .map((said) => `${said.mine || !other ? "" : `${other}: `}${saidBy(said)}`);
  }

  /** Hear what the person promises from here on: their microphone is heard too. */
  async listen(promises: SessionPromises): Promise<void> {
    if (this.#over || this.#promises) return;
    this.#promises = promises;
    this.#ear = new PromiseEar({
      ask: (r) => this.#deps.ask(r),
      lang: this.#deps.lang,
      context: () => promises.context(),
      promised: (promise) => promises.heard(promise),
    });
    this.#offs.push(promises.watch(() => this.#push()));
    await this.#microphone();
  }

  /** The person's own words, heard once however many want them. */
  async #microphone(): Promise<void> {
    if (this.#mine) return;
    this.#mine = true;
    const { core, from } = this.#deps;
    const mine = await core
      .call("audio.capture.start", { scope: SCOPE, transcribe: { lang: from(), lines: true } })
      .catch(() => undefined);
    if (!mine) return;
    this.#captures.push(`mine:${mine.captureId}`);
    // It ended while the microphone was starting: nothing would stop this capture.
    if (this.#over)
      await core
        .call("audio.capture.stop", { captureId: mine.captureId, scope: SCOPE })
        .catch(() => {});
  }

  /** Start hearing the meeting on screen, or the app in front; answers why not, if not. */
  async start(): Promise<Refusal | undefined> {
    const { core } = this.#deps;
    this.#offs.push(core.onEvent((event) => this.#event(event)));
    let started: AudioCaptureStartResult;
    try {
      started = await core.call("audio.capture.start", {
        scope: SCOPE,
        app: {},
        transcribe: { lang: this.#deps.from(), lines: true },
      });
    } catch (e) {
      this.#close();
      return refusalOf(e);
    }
    this.#captures.push(started.captureId);
    this.#app = started.app?.name ?? "";
    this.#pid = started.app?.pid;
    this.#window = started.app?.over;
    if (this.#deps.mine()) await this.#microphone();
    const room = this.#deps.room;
    if (room) {
      this.#room(room.now());
      this.#offs.push(room.watch((state) => this.#room(state)));
    }
    this.#offs.push(
      this.#deps.clock.after(SILENT_MS, () => {
        if (!this.#heard && !this.#over) this.#deps.silent(this.#app);
      }),
    );
    this.#push();
    return undefined;
  }

  /** The person stopped it: her summary follows. */
  async stop(): Promise<void> {
    if (this.#over) return;
    this.#over = true;
    // Stopping a capture that ended already is no error.
    for (const id of this.#captures) {
      const captureId = id.replace(/^mine:/u, "");
      await this.#deps.core.call("audio.capture.stop", { captureId, scope: SCOPE }).catch(() => {});
    }
    const last = this.#lines.end();
    if (last) this.#translator.add(last);
    let drained: () => void = () => {};
    const waited = new Promise<void>((resolve) => {
      drained = this.#deps.clock.after(DRAIN_MS, resolve);
    });
    const read = Promise.all([this.#translator.idle(), this.#ear?.idle()]);
    await Promise.race([read, waited]);
    drained();
    this.#translator.stop();
    this.#close();
    this.#deps.show(null);
    const lines = [...this.#lines.transcript()];
    this.#lines.forget();
    this.#gone = true;
    this.#deps.ended({ app: this.#app, lines });
  }

  #close(): void {
    for (const off of this.#offs.splice(0)) off();
  }

  #event(event: BridgeEvent): void {
    if (event.event === "audio.ended") {
      // The app's sound ended (it quit, or the person stopped it from the chrome).
      if (this.#captures[0] === event.data.captureId) void this.stop();
      return;
    }
    if (event.event !== "audio.heard") return;
    const { captureId, text, final, line } = event.data;
    const mine = this.#captures.includes(`mine:${captureId}`);
    if (!mine && this.#captures[0] !== captureId) return;
    const key = `${captureId}:${line ?? 0}`;
    let n = this.#seq.get(key);
    if (n === undefined) {
      n = this.#next++;
      this.#seq.set(key, n);
    }
    if (text.trim()) this.#heard = true;
    if (!mine) this.#ear?.theirs(n, text);
    // The others' voice from the speakers, heard again by the microphone: it shows once, as theirs.
    const words = mine && this.#ear?.echoed(text) ? "" : text;
    this.#shown.heard(n);
    const before = this.#lines.transcript().slice(-BEFORE).map(saidBy);
    const ready = this.#lines.heard(n, words, final, mine);
    if (ready) this.#translator.add({ n: ready.n, heard: ready.heard, ...(mine ? { mine } : {}) });
    else if (mine && final && words.trim() && !this.#translated) this.#ear?.heard(words, before);
    this.#push();
  }

  #room(state: AttentionState): void {
    if (state.active.includes("meeting")) this.#met = true;
    else if (this.#met && !this.#over) {
      // The meeting that held during the subtitles ended: so do they.
      void this.stop();
      return;
    }
    const was = this.#shown.hidden();
    this.#shown.room(subtitlesShow(state), this.#lines.newest());
    if (was !== this.#shown.hidden()) this.#push();
  }

  /** What the HUD shows now. */
  view(): HudSubtitles | null {
    if (this.#over || this.#shown.hidden()) return null;
    const other = this.#promises?.other();
    const lines = this.#lines.shown(this.#shown.after()).map((line): HudSubtitleLine => {
      const pending = line.text === undefined;
      const asked = line.toYou ? "you" : line.question ? "question" : undefined;
      return {
        text: line.text ?? line.heard,
        ...(pending ? { pending } : {}),
        ...(asked ? { asked } : {}),
        ...(line.mine ? { mine: true } : other ? { who: other } : {}),
      };
    });
    const work = this.#promises?.rows() ?? [];
    return {
      app: this.#app,
      ...(this.#pid ? { pid: this.#pid } : {}),
      lines,
      ...(work.length ? { work } : {}),
    };
  }

  #push(): void {
    this.#deps.show(this.view());
  }
}
