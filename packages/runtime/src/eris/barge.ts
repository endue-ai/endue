/**
 * The person cutting in over her (ADR 0610, ADR 0757). While a line that can be cut in on plays (her
 * voice through the desk's own output), an echo ear listens on this computer with her voice taken
 * out, and the core ends the line once its words begin with a cut-in ("잠깐", "wait") or the person
 * says two words of their own ("내일 일정"), or once their voice held (ADR 0886). What the person
 * says is their next line, heard on the same ear: the words the core names (up to and with a
 * cut-in, or those before the person began) are left out, so neither what was left of her voice nor
 * the cut-in reaches the brain; a cut on the voice alone names none, and a cut-in at the line's start
 * is left out instead.
 */
import { type Language, spokenLanguage } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import { cutIn, normal } from "./cut-words";
import { captureEar } from "./ear-capture";
import { haltIntent, stopWord } from "./halt-intent";
import type { Ear, Speech, TalkDeps } from "./talk-types";
import { taskIntent } from "./task-intent";

const lead = (text: string) => text.replace(/^[\s,.!?;:、。，！？…]+/u, "").trim();

/** `text` past the words the core left out of the cut (`heard`, as the ear heard them then). */
export function after(heard: string, text: string): string {
  const cut = heard.trim();
  const all = text.trim();
  if (!cut) return all;
  if (all.startsWith(cut)) return lead(all.slice(cut.length));
  // The recogniser may have changed its mind about earlier words: leave out as many.
  return lead(all.split(/\s+/).slice(cut.split(/\s+/).length).join(" "));
}

/** An echo ear in `lang` over the desk's microphone, where the desk plays her voice itself. */
export async function echoEar(
  audio: ShellBridge["audio"] | undefined,
  lang: Language,
): Promise<Ear | null> {
  if (!audio?.capture || !audio.out) return null;
  const ear = await captureEar(audio.capture, spokenLanguage(lang), undefined, undefined, true)
    .then((ear) => (typeof ear === "object" ? ear : null))
    .catch(() => null);
  return ear;
}

/** `ear` with the words the core left out of the cut (a cut-in, what came before) left out. */
export function past(ear: Ear, heard: string): Ear {
  return lineOf(ear, (text) => after(heard, text));
}

/** `ear` whose words are `line` of what it heard. */
function lineOf(ear: Ear, line: (text: string) => string): Ear {
  return {
    live: ear.live,
    words: ear.words,
    bands: (now) => ear.bands(now),
    interim: () => line(ear.interim()),
    close: async (voiced) => line(await ear.close(voiced)),
    ...(ear.final ? { final: () => ear.final?.() } : {}),
  };
}

/** `text` past a cut-in among its first words ("잠깐 그거 말고" is "그거 말고"); as it is without one. */
export function pastCutIn(lang: Language, text: string): string {
  const said = text
    .trim()
    .split(/\s+/)
    .filter((word) => normal(word).length > 0);
  const end = cutIn(lang, said.map(normal));
  return end === null ? text.trim() : lead(said.slice(end).join(" "));
}

/**
 * The person's next line after a cut (ADR 0886): past the words the core named, and when it named
 * none (her voice cut as the person's held, before a word), past a cut-in at its start, so "멈춰"
 * alone is no line. While a task runs, a line that only says "그만", "취소" or "됐어" is kept whole:
 * it stops everything.
 */
export function pastCut(
  ear: Ear,
  heard: string,
  lang: () => Language,
  working: () => boolean,
): Ear {
  return lineOf(ear, (text) => {
    if (working() && stopWord(text)) return text.trim();
    const rest = after(heard, text);
    return heard.trim() ? rest : pastCutIn(lang(), rest);
  });
}

/** The echo ear of one line at a time. */
export class Barge {
  readonly #deps: Pick<TalkDeps, "cutEar" | "lang" | "working">;
  #ear: Ear | undefined;
  /** Bumped by every line and every close, so an ear that opens late is closed. */
  #line = 0;

  constructor(deps: Pick<TalkDeps, "cutEar" | "lang" | "working">) {
    this.#deps = deps;
  }

  /** While `speech` plays, listen past it; `cut` gets the ear once the person cut in. */
  listen(speech: Speech, cut: (ear: Ear) => void): void {
    this.close();
    const open = this.#deps.cutEar;
    if (!open || !speech.onCut) return;
    const line = ++this.#line;
    void open.call(this.#deps).then(
      (ear) => {
        if (line === this.#line) this.#ear = ear ?? undefined;
        else void ear?.close().catch(() => {});
      },
      () => {},
    );
    speech.onCut((heard) => {
      const ear = this.#ear;
      if (line !== this.#line || !ear) return;
      this.#ear = undefined;
      this.#line++;
      // When the person named a task before the cut word, keep the target too.
      const working = () => this.#deps.working?.() ?? false;
      const lang = () => this.#deps.lang();
      cut(taskIntent(heard) || haltIntent(heard) ? ear : pastCut(ear, heard, lang, working));
    });
  }

  /** The line ended, or the turn stopped: its ear closes. */
  close(): void {
    this.#line++;
    void this.#ear?.close().catch(() => {});
    this.#ear = undefined;
  }
}
