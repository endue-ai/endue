/**
 * The shapes a spoken turn (`talk.ts`) works with: the ear it listens through, the voice it speaks
 * with, the answer it gets, hands-free use, and what the desk gives it.
 */

import type { AudioLang, Language } from "@endue-ai/bridge";
import type { Bands, BrainTurnReason, WordTime } from "../bridge/types";
import type { FinalWords } from "./final-words";
import type { Foresight } from "./foresee";
import type { ErisState } from "./states";
import type { TurnSight } from "./turn-sight";

/** Where the user's voice comes from during a turn. */
export interface Ear {
  /** Nine band energies (0..1) at `now`. */
  bands(now: number): Bands;
  /**
   * Stop listening; resolves with the final words ("" when none were heard). `voiced` false: no
   * voice was heard in it, or no one reads its words, so only the device writes it down (ADR 0780).
   */
  close(voiced?: boolean): Promise<string>;
  /** False for the recorded sample voice. */
  readonly live: boolean;
  /** Whether it turns speech into words. */
  readonly words: boolean;
  /** The words heard so far. */
  interim(): string;
  /** The line's audio as 16 kHz, where the ear keeps it: for the voice check (ADR 0613). */
  voice?(): Int16Array | undefined;
  /** The line's last eight seconds as 16 kHz, where the ear keeps them: for its end (ADR 0880). */
  tail?(): Int16Array | undefined;
  /**
   * How the final words, come after the line closed, compare with the words that stood when it did
   * (ADR 0878); undefined until they come, or when no words stood.
   */
  final?(): FinalWords | undefined;
  /** Her voice played through the desk is taken out of what it hears (ADR 0610, ADR 0877). */
  readonly echoed?: boolean;
}

/** Her lines as the desk plays them: whether one sounds now, and what the latest one says. */
export interface HerVoice {
  /** A line of hers sounds now, or ended a moment ago (`ECHO_TAIL_MS`, `sounding.ts`). */
  playing(): boolean;
  /** The text of the line that sounds now, or that ended last; "" when none said one. */
  said(): string;
}

/** The platform's voice saying a line. */
export interface Speech {
  readonly done: Promise<void>;
  readonly waitForEnd?: boolean;
  stop(): void;
  /**
   * Only where her voice plays through the desk's own output (ADR 0610): an echo ear can hear the
   * person past it, and `listener` gets the words that cut her, before `done` resolves.
   */
  onCut?(listener: (heard: string) => void): void;
  /**
   * A sentence of the line begins to sound (ADR 0611): its index, its text, and whether the voice
   * could tell (`exact` false: when the sentence was handed to it).
   */
  onBegin?(listener: (index: number, text: string, exact: boolean) => void): void;
  /**
   * A sentence whose voice is slow shows before her voice says it: its index and text. Its
   * `onBegin` follows, when her voice says it, or with `exact` false when none does.
   */
  onShow?(listener: (index: number, text: string) => void): void;
}

/** Her voice saying a reply while the brain still streams it (ADR 0611). */
export interface SpeechQueue extends Speech {
  /** The next finished sentence. */
  push(sentence: string): void;
  /** No more sentences: `done` resolves once the last is said. */
  end(): void;
  /** Nothing more is said; `why` names what stopped it, for how her answers ended (ADR 0906). */
  stop(why?: string): void;
}

/**
 * Where a spoken turn's time goes, each in ms after the person's last word (ADR 0611): the line was
 * judged over (`ended`), its final words were in (`heard`), it went to the brain (`asked`), the
 * brain's first words came in (`first`), and her first sentence was handed to her voice (`handed`).
 */
export type Stage = "ended" | "heard" | "asked" | "first" | "handed";

/** One turn's times from the end of the person's line to her first sound, in ms (ADR 0611). */
export interface Measured {
  ack?: number;
  answer?: number;
  /** A voice that cannot tell when its sound starts was timed from when it was handed the line. */
  approximate: boolean;
  /** When each stage of the turn was passed; a stage the turn never passed is left out. */
  stages?: Partial<Record<Stage, number>>;
  /** How the line's final words compared with the words that stood (ADR 0878), once they came. */
  final?: FinalWords;
}

export interface Reply {
  text: string;
  words?: WordTime[];
  /** Set when the turn failed: `text` is then its own sentence (ADR 0405). */
  reason?: BrainTurnReason;
}

/**
 * What asking for the microphone gave: the microphone; `none`, allowed but with no microphone to
 * open; `refused`, the person or the OS said no to the microphone; `unheard`, this computer cannot
 * turn speech into words, so no microphone was opened; `speech-refused`, the OS refused speech
 * recognition.
 */
export type Opened = Ear | "none" | "refused" | "unheard" | "speech-refused";

/** What hands-free use made of a heard line (voice.hear, ADR 0444). */
export interface HandsFreeHeard {
  /** `quiet`: nothing to show; `shown`: handled; `eris`: run a turn with `text`. */
  heard: "quiet" | "shown" | "eris";
  line?: string;
  mark?: "done" | "working" | "asking" | "problem";
  text?: string;
  /** The line ended the conversation (stop, rest): no follow-up window opens. */
  ends?: boolean;
  /** A question back to say aloud before she listens again (ADR 0696); `line` shows it too. */
  say?: string;
}

/**
 * Kept listening (a long press on her, ADR 0711): while it is on she listens again after every
 * line, and a listen that hears no words ends without a line of hers.
 */
export interface Kept {
  on(): boolean;
  /** It ends: "stop" or "rest" was heard, the turn was cancelled, or her ear cannot hear. */
  end(): void;
  /** Whether a line's last words end it ("stop", "rest"), where hands-free use does not hear it. */
  ends(words: string): boolean;
}

/** Hands-free use: every heard line goes to it first, and she listens again after each. */
export interface HandsFree {
  hear(text: string, final: boolean, lang: AudioLang): Promise<HandsFreeHeard>;
  /** Its numbered lists (voice.list): the apps a misheard name could be, or what can be said. */
  onList?(listener: (items: readonly string[]) => void): () => void;
}

export interface TalkDeps {
  lang(): Language;
  /** The words so far read by the desk's decision model (ADR 0800); absent where it cannot. */
  foresight?: Foresight;
  /** The line's end heard by the line-end model (ADR 0880); absent where the desk has none. */
  turns?: TurnSight;
  /** Hands-free use while the person has it on; undefined otherwise. */
  handsFree?(): HandsFree | undefined;
  /** False where her name, not the end of a line, opens her ear again (ADR 0503). */
  listensAgain?(): boolean;
  /** Kept listening; absent where nothing keeps her ear open. */
  kept?: Kept;
  /**
   * Where her name opens her ear: seconds she keeps listening after a line ran, without her name
   * (`desk.eris.follow-up`, ADR 0601); 0 for none.
   */
  followUp?(): number;
  /**
   * Her ear opened for a turn the person started (her name, a click, her shortcut): not a
   * follow-up window or the next line of hands-free use. Her wake earcon plays (ADR 0602).
   */
  woke?(): void;
  /** The one line and mark a heard line ended with. */
  shown?(line: string, mark: NonNullable<HandsFreeHeard["mark"]>): void;
  /** Ask for the microphone and open it once the person allows it. */
  openEar(signal: AbortSignal): Promise<Opened>;
  /**
   * The brain's answer; `soFar` hears the answer so far while it streams (ADR 0611); `voice` is
   * the line's audio, for the voice check of a spoken approval (ADR 0613).
   */
  answer(
    heard: string,
    soFar?: (text: string) => void,
    voice?: Int16Array,
    lastFrame?: number,
  ): Promise<Reply>;
  /**
   * The words heard so far, shown under her; "" when there are none. `final` once her ear closed:
   * the line's last words, "" when none came (ADR 0666 counts such a wake as false).
   */
  hearing(words: string, final?: boolean): void;
  /**
   * She cannot hear words here: say `line` (once a session; null after) and open the talk line
   * with the caret in it.
   */
  typeInstead(line: string | null): void;
  /** A failed turn: its own sentence, and the command that fixes it. */
  failed(text: string, reason: BrainTurnReason): void;
  /**
   * The answer to a line whose turn went on while the person moved on to the next (ADR 0728): a
   * click or her name while she thought. Absent where nothing takes it: it is dropped as before.
   */
  later?(reply: Reply): void;
  /** Show the line as soul text with these pulses (ms after it starts); returns when it starts. */
  line(text: string, words: WordTime[], pulses: number[]): number;
  /** Say the line aloud; null when there is no voice, or she does not speak `lang`. */
  voice(text: string, lang: Language): Speech | null;
  /**
   * Her ear while a line that can be cut in on plays (ADR 0610): an on-device capture with her
   * voice taken out; null where the desk cannot take it out. Nothing it hears leaves the computer.
   */
  cutEar?(): Promise<Ear | null>;
  /**
   * Whether a task of hers is open (ADR 0886): a line that only says "그만", "취소" or "됐어" then
   * stops everything, so a cut keeps it whole.
   */
  working?(): boolean;
  /**
   * Whether a line of hers sounds through the desk now, or did a moment ago, whoever said it
   * (`sounding.ts`, ADR 0853): what her ear hears then is her own voice, left out of the line.
   */
  sounding?(): boolean;
  /** Her lines as they play, for an ear with her voice taken out (`pastHer`, ADR 0877). */
  herVoice?: HerVoice;
  /** Her voice for a reply that streams in; null when she has no voice, as `voice`. */
  voiceQueue?(lang: Language): SpeechQueue | null;
  /** A short ack while the brain thinks ("네, 볼게요"), made or kept on this computer; or null. */
  ack?(lang: Language): Speech | null;
  /** A turn's first-sound times, once her answer began to sound (ADR 0611). */
  measured?(run: Measured): void;
  setState(state: ErisState): void;
  /** Stop the soul text and the pulses that have not left the core. */
  hush(): void;
}
