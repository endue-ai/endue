/**
 * One live subtitles session (ADR 0832): the core hears one app's sound line by line (audio.capture
 * with `app` and `transcribe.lines`), and the person's microphone too only when they asked
 * (`desk.eris.subtitles.mine`); each line is assembled (`lines.ts`), translated where the others
 * speak another language (`translate.ts`), and shown through her HUD under the app's window, except
 * while the screen is shared (`rule.ts`). It ends when the person stops it, the app's sound ends, or
 * a meeting that held during it ends; then the transcript, in memory until then, makes her summary
 * (`ended`) and is forgotten.
 */
import type {
  AttentionState,
  AudioCaptureStartResult,
  BridgeClient,
  BridgeEvent,
  Language,
} from "@endue-ai/bridge";
import type { HudSubtitleLine, HudSubtitles } from "../eris/hud";
import type { Answer, AskRequest } from "../propose/asker";
import { type Said, Lines } from "./lines";
import { Shown, subtitlesShow } from "./rule";
import { Translator } from "./translate";

const SCOPE = { permission: "audio:capture" } as const;
/** With no words this long after the start, she says where the grant is. */
export const SILENT_MS = 30_000;
/** How long the end waits for the translations in flight. */
const DRAIN_MS = 8000;

/** Why a session could not start. */
export type Refusal = "none" | "unsupported" | "unheard" | "refused" | "failed";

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
  readonly #shown = new Shown();
  readonly #translator: Translator;
  /** Each capture's line numbers, as the session numbers them in order of first sight. */
  readonly #seq = new Map<string, number>();
  readonly #mine = new Set<number>();
  #captures: string[] = [];
  #app = "";
  #pid: number | undefined;
  #next = 0;
  #heard = false;
  #met = false;
  #over = false;
  /** Its end was handed over: nothing it hears later shows. */
  #gone = false;
  readonly #offs: (() => void)[] = [];

  constructor(deps: SessionDeps) {
    this.#deps = deps;
    const translated = deps.from() !== deps.lang();
    this.#lines = new Lines({ translated, names: deps.names() });
    this.#translator = new Translator(
      { ask: (r) => deps.ask(r), from: deps.from, to: deps.lang },
      (n, text) => {
        if (this.#gone) return;
        this.#lines.translated(n, text ?? this.#lines.heardOf(n));
        this.#push();
      },
    );
  }

  /** The app heard, once started. */
  app(): string {
    return this.#app;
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
    if (this.#deps.mine()) {
      const mine = await core
        .call("audio.capture.start", {
          scope: SCOPE,
          transcribe: { lang: this.#deps.from(), lines: true },
        })
        .catch(() => undefined);
      if (mine) this.#captures.push(`mine:${mine.captureId}`);
    }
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
    await Promise.race([this.#translator.idle(), waited]);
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
      if (mine) this.#mine.add(n);
    }
    if (text.trim()) this.#heard = true;
    this.#shown.heard(n);
    const ready = this.#lines.heard(n, text, final);
    if (ready) this.#translator.add({ n: ready.n, heard: ready.heard });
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
    const lines = this.#lines.shown(this.#shown.after()).map((line): HudSubtitleLine => {
      const pending = line.text === undefined;
      const asked = line.toYou ? "you" : line.question ? "question" : undefined;
      return {
        text: line.text ?? line.heard,
        ...(pending ? { pending } : {}),
        ...(asked ? { asked } : {}),
        ...(this.#mine.has(line.n) ? { mine: true } : {}),
      };
    });
    return { app: this.#app, ...(this.#pid ? { pid: this.#pid } : {}), lines };
  }

  #push(): void {
    this.#deps.show(this.view());
  }
}
