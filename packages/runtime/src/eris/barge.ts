/**
 * The person cutting in over her (ADR 0610, ADR 0757). While a line that can be cut in on plays (her
 * voice through the desk's own output), an echo ear listens on this computer with her voice taken
 * out, and the core ends the line once its words begin with a cut-in ("잠깐", "wait") or the person
 * says two words of their own ("내일 일정"). What the person says is their next line, heard on the
 * same ear: the words the core names (up to and with a cut-in, or those before the person began) are
 * left out, so neither what was left of her voice nor the cut-in reaches the brain.
 */
import { type Language, spokenLanguage } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import { captureEar } from "./ear-capture";
import { haltIntent } from "./halt-intent";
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
  return {
    live: ear.live,
    words: ear.words,
    bands: (now) => ear.bands(now),
    interim: () => after(heard, ear.interim()),
    close: async (voiced) => after(heard, await ear.close(voiced)),
  };
}

/** The echo ear of one line at a time. */
export class Barge {
  readonly #deps: Pick<TalkDeps, "cutEar">;
  #ear: Ear | undefined;
  /** Bumped by every line and every close, so an ear that opens late is closed. */
  #line = 0;

  constructor(deps: Pick<TalkDeps, "cutEar">) {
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
      cut(taskIntent(heard) || haltIntent(heard) ? ear : past(ear, heard));
    });
  }

  /** The line ended, or the turn stopped: its ear closes. */
  close(): void {
    this.#line++;
    void this.#ear?.close().catch(() => {});
    this.#ear = undefined;
  }
}
