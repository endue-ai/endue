import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import type { Bands, BrainTurnReason, WordTime } from "../bridge/types";
import { END_COMPLETE_MS, END_UNSURE_MS } from "./endpoint";
import type { ErisState } from "./states";
import {
  type Ear,
  FAILED_LINES,
  MIN_THINK_MS,
  NO_SPEECH_MS,
  NOTHING_LINES,
  type Opened,
  REFUSED_LINES,
  type Reply,
  SPEECH_REFUSED_LINES,
  Talk,
  type TalkDeps,
  UNHEARD_LINES,
} from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A turn with a fake ear and brain; records her states, lines and voice. */
function turn(
  options: {
    ear?: Opened | Promise<Opened> | (() => Opened);
    reply?: Reply;
    fails?: boolean;
    lang?: Language;
  } = {},
) {
  const states: ErisState[] = [];
  const hearing: string[] = [];
  const typed: Array<string | null> = [];
  const failed: Array<[string, BrainTurnReason]> = [];
  const lines: { text: string; words: WordTime[]; pulses: number[] }[] = [];
  const said: string[] = [];
  const saidIn: Language[] = [];
  const asked: string[] = [];
  let hushed = 0;
  let asks = 0;
  let now = 0;
  const deps: TalkDeps = {
    lang: () => options.lang ?? "en",
    openEar: async () => {
      asks++;
      const ear = options.ear;
      return typeof ear === "function" ? ear() : (ear ?? "none");
    },
    answer: async (text) => {
      asked.push(text);
      if (options.fails) throw new Error("the bridge went away");
      return options.reply ?? { text: `You said ${text}.` };
    },
    hearing: (words) => {
      if (hearing.at(-1) !== words) hearing.push(words);
    },
    typeInstead: (line) => typed.push(line),
    failed: (text, reason) => failed.push([text, reason]),
    line: (text, words, pulses) => {
      lines.push({ text, words, pulses });
      return now;
    },
    voice: (text, lang) => {
      said.push(text);
      saidIn.push(lang);
      return null;
    },
    setState: (s) => states.push(s),
    hush: () => {
      hushed++;
    },
  };
  const talk = new Talk(deps);
  const run = async (until: number, step = 20) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return {
    talk,
    deps,
    states,
    lines,
    said,
    saidIn,
    asked,
    hearing,
    typed,
    failed,
    run,
    hushed: () => hushed,
    asks: () => asks,
    at: () => now,
  };
}

/**
 * A microphone that hears speech from `from` to `to`, and recognises `words`: half of them as the
 * words so far while it hears, all of them once it closes.
 */
function mic(from: number, to: number, words = ""): Ear {
  const loud: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
  let now = 0;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return at >= from && at < to ? loud : [0, 0, 0, 0, 0, 0, 0, 0, 0];
    },
    interim: () => (now >= from ? words.split(" ").slice(0, 1).join(" ") : ""),
    close: async () => words,
  };
}

describe("a spoken turn with Eris", () => {
  test.each(LANGUAGES)("on a %s desk her lines and her voice are in its language", async (lang) => {
    const t = turn({ ear: mic(100, 600, "…"), reply: { text: "…" }, lang });
    t.talk.toggle(0);
    await t.run(6000);
    expect(t.saidIn).toEqual([lang]);
    const nothing = turn({ ear: mic(100, 600, ""), lang });
    nothing.talk.toggle(0);
    await nothing.run(6000);
    expect(nothing.lines.map((l) => l.text)).toEqual([NOTHING_LINES[lang]]);
    expect(nothing.saidIn).toEqual([lang]);
  });

  test("on a German desk her lines are German, and her voice is asked for German", async () => {
    const t = turn({
      ear: mic(100, 600, "open mail"),
      reply: { text: "Mail ist offen." },
      lang: "de",
    });
    t.talk.toggle(0);
    await t.run(6000);
    expect(t.lines.map((l) => l.text)).toEqual(["Mail ist offen."]);
    expect(t.saidIn).toEqual(["de"]);
    const refused = turn({ ear: "refused", lang: "de" });
    refused.talk.toggle(0);
    await refused.run(3000);
    expect([...refused.typed, ...refused.lines.map((l) => l.text)]).toContain(REFUSED_LINES.de);
    expect(REFUSED_LINES.de).not.toBe(REFUSED_LINES.en);
  });

  test("native playback outlives the caption estimate and a new turn interrupts it immediately", async () => {
    const t = turn();
    let finished = false;
    let finish!: () => void;
    t.deps.voice = () => ({
      waitForEnd: true,
      done: new Promise<void>((resolve) => {
        finish = resolve;
      }),
      stop() {
        finished = true;
        finish();
      },
    });
    t.talk.toggle(0);
    await flush();
    t.talk.update(1);
    t.talk.update(90000);
    expect(t.talk.phase).toBe("speaking");
    t.talk.toggle(90001);
    expect(finished).toBe(true);
    expect(t.talk.phase).toBe("asking");
    t.talk.dispose();
  });

  test("listens, thinks, then speaks what the brain answers", async () => {
    const t = turn({ ear: mic(100, 1200, "what's on today") });
    t.talk.toggle(0);
    await flush();
    expect(t.talk.phase).toBe("listening");
    expect(t.states).toEqual(["listening"]);
    await t.run(1200 + END_COMPLETE_MS + 40);
    expect(t.talk.phase).toBe("thinking");
    expect(t.states.at(-1)).toBe("thinking");
    const thinking = t.at();
    await t.run(thinking + MIN_THINK_MS + 40);
    expect(t.asked).toEqual(["what's on today"]);
    expect(t.talk.phase).toBe("speaking");
    expect(t.lines[0]?.text).toBe("You said what's on today.");
    expect(t.said).toEqual(["You said what's on today."]);
    await t.run(t.at() + 5000);
    expect(t.talk.phase).toBe("off");
  });

  test("thinking shows for at least MIN_THINK_MS even when the answer is instant", async () => {
    const t = turn({ ear: mic(0, 200, "hi") });
    t.talk.toggle(0);
    // "hi" reads complete: the short pause after the last loud frame (180) ends the line.
    await t.run(200 + END_COMPLETE_MS);
    expect(t.talk.phase).toBe("thinking");
    const from = t.at();
    await t.run(from + MIN_THINK_MS - 100);
    expect(t.talk.phase).toBe("thinking");
    await t.run(from + MIN_THINK_MS + 40);
    expect(t.talk.phase).toBe("speaking");
  });

  test("heard_words_go_to_the_brain_as_a_typed_line", async () => {
    const t = turn({ ear: mic(0, 400, "what time is it") });
    t.talk.toggle(0);
    await t.run(400 + END_UNSURE_MS + MIN_THINK_MS + 100);
    expect(t.asked).toEqual(["what time is it"]);
    // The words so far stood under her while she listened; the final words stay.
    expect(t.hearing).toContain("what");
    expect(t.hearing.at(-1)).toBe("what time is it");
    expect(t.lines[0]?.text).toBe("You said what time is it.");
  });

  test("a_voice_without_words_is_not_answered_with_a_sample", async () => {
    const heard = turn({ ear: mic(0, 400) });
    heard.talk.toggle(0);
    await heard.run(400 + END_UNSURE_MS + MIN_THINK_MS + 100);
    expect(heard.asked).toEqual([]);
    expect(heard.lines.map((l) => l.text)).toEqual([NOTHING_LINES.en]);
    const quiet = turn({ ear: mic(0, 0) });
    quiet.talk.toggle(0);
    await quiet.run(NO_SPEECH_MS + MIN_THINK_MS + 100, 50);
    expect(quiet.lines.map((l) => l.text)).toEqual([NOTHING_LINES.en]);
  });

  test("a_failed_answer_says_the_turns_own_line", async () => {
    const own = turn({
      ear: mic(0, 200, "hello"),
      reply: { text: "I can't reach a brain right now.", reason: "no_brain" },
    });
    own.talk.toggle(0);
    await own.run(200 + END_UNSURE_MS + MIN_THINK_MS + 80);
    expect(own.failed).toEqual([["I can't reach a brain right now.", "no_brain"]]);
    expect(own.lines).toEqual([]);
    expect(own.talk.phase).toBe("off");

    const thrown = turn({ ear: mic(0, 200, "hello"), fails: true });
    thrown.talk.toggle(0);
    await thrown.run(200 + END_UNSURE_MS + MIN_THINK_MS + 80);
    expect(thrown.failed).toEqual([[FAILED_LINES.en, "failed"]]);
    expect(thrown.lines).toEqual([]);
  });

  test("without_a_recogniser_no_microphone_is_opened", async () => {
    const t = turn({ ear: "unheard" });
    t.talk.toggle(0);
    await flush();
    expect(t.states).not.toContain("listening");
    expect(t.talk.phase).toBe("off");
    // Once a session she says why; the talk line opens every time.
    expect(t.typed).toEqual([UNHEARD_LINES.en]);
    t.talk.toggle(t.at());
    await flush();
    expect(t.typed).toEqual([UNHEARD_LINES.en, null]);
    expect(t.asked).toEqual([]);
    expect(t.lines).toEqual([]);
  });

  test("an OS that refuses recognition is told every time, and the talk line opens", async () => {
    const t = turn({ ear: "speech-refused" });
    t.talk.toggle(0);
    await flush();
    t.talk.toggle(t.at());
    await flush();
    // She says the OS refused, and where to allow it; not that this computer cannot hear words.
    expect(t.typed).toEqual([SPEECH_REFUSED_LINES.en, SPEECH_REFUSED_LINES.en]);
    expect(SPEECH_REFUSED_LINES.en).toContain("Speech Recognition");
    expect(SPEECH_REFUSED_LINES.en).not.toBe(UNHEARD_LINES.en);
  });

  test("a click while she listens stops listening and answers", async () => {
    const t = turn({ ear: mic(0, 10_000, "stop here") });
    t.talk.toggle(0);
    await t.run(600);
    t.talk.toggle(t.at());
    expect(t.talk.phase).toBe("thinking");
    await t.run(t.at() + MIN_THINK_MS + 40);
    expect(t.asked).toEqual(["stop here"]);
  });

  test("a click while she speaks stops her and listens again; Escape ends the turn", async () => {
    const t = turn({ ear: mic(0, 200, "hello") });
    t.talk.toggle(0);
    await t.run(200 + END_UNSURE_MS + MIN_THINK_MS + 80);
    expect(t.talk.phase).toBe("speaking");
    t.talk.toggle(t.at());
    expect(t.hushed()).toBe(1);
    await flush();
    expect(t.talk.phase).toBe("listening");
    t.talk.cancel();
    expect(t.talk.phase).toBe("off");
    expect(t.states.at(-1)).toBe("idle");
  });

  test("an answer from a cancelled turn is dropped", async () => {
    let answer: (r: Reply) => void = () => {};
    const t = turn({ ear: mic(0, 200, "slow") });
    const talk = new Talk({
      lang: () => "en",
      openEar: async () => mic(0, 200, "slow"),
      answer: () => new Promise<Reply>((r) => (answer = r)),
      hearing: () => {},
      typeInstead: () => {},
      failed: () => {},
      line: (text, words, pulses) => {
        t.lines.push({ text, words, pulses });
        return 0;
      },
      voice: () => null,
      setState: () => {},
      hush: () => {},
    });
    talk.toggle(0);
    await flush();
    talk.update(100);
    talk.toggle(150);
    await flush();
    talk.cancel();
    answer({ text: "too late" });
    await flush();
    talk.update(5000);
    expect(talk.phase).toBe("off");
    expect(t.lines).toEqual([]);
  });

  test("she asks before she listens: nothing says listening until the microphone is allowed", async () => {
    let allow: (opened: Opened) => void = () => {};
    const t = turn({ ear: new Promise<Opened>((r) => (allow = r)) });
    t.talk.toggle(0);
    await t.run(400);
    expect(t.talk.phase).toBe("asking");
    expect(t.states).not.toContain("listening");
    // A second click while the question is up asks nothing more.
    t.talk.toggle(t.at());
    await flush();
    expect(t.asks()).toBe(1);
    expect(t.talk.phase).toBe("asking");
    allow(mic(t.at(), t.at() + 300, "hello"));
    await flush();
    expect(t.talk.phase).toBe("listening");
    expect(t.states).toEqual(["listening"]);
  });

  test("a refused microphone is no listening: she says she can be typed to, and the turn ends", async () => {
    const t = turn({ ear: "refused" });
    t.talk.toggle(0);
    await flush();
    expect(t.states).not.toContain("listening");
    expect(t.talk.phase).toBe("speaking");
    expect(t.lines.map((l) => l.text)).toEqual([REFUSED_LINES.en]);
    await t.run(8000, 50);
    expect(t.talk.phase).toBe("off");
    expect(t.asked).toEqual([]);
  });

  test("Escape while she asks ends the turn, and the late answer is dropped", async () => {
    let allow: (opened: Opened) => void = () => {};
    const t = turn({ ear: new Promise<Opened>((r) => (allow = r)) });
    t.talk.toggle(0);
    await flush();
    t.talk.cancel();
    expect(t.talk.phase).toBe("off");
    allow(mic(0, 300, "late"));
    await t.run(3000);
    expect(t.talk.phase).toBe("off");
    expect(t.states).not.toContain("listening");
  });

  test("each syllable sends a pulse", async () => {
    const t = turn({ ear: mic(0, 200, "x"), reply: { text: "Good morning" } });
    t.talk.toggle(0);
    await t.run(200 + END_UNSURE_MS + MIN_THINK_MS + 80);
    // Good (1) + mor-ning (2)
    expect(t.lines[0]?.pulses).toHaveLength(3);
  });
});
