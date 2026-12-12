/**
 * A spoken line hands `hearing` its final words, marked final, and "" when nothing was heard, so
 * the desk can tell a wake that heard no words (ADR 0666, #1319).
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, NO_SPEECH_MS, Talk, type TalkDeps } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A microphone that hears `words` from 100 ms on, or nothing. */
function mic(words: string): Ear {
  let opened = -1;
  let now = 0;
  const said = () => words !== "" && opened >= 0 && now - opened >= 100;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      if (opened < 0) opened = at;
      return words && at - opened >= 100 && at - opened < 500 ? LOUD : SILENT;
    },
    interim: () => (said() ? words : ""),
    close: async () => (said() ? words : ""),
  };
}

function desk(ear: Ear) {
  const heard: string[] = [];
  let now = 0;
  const deps: TalkDeps = {
    lang: () => "ko",
    openEar: async () => ear,
    answer: async () => ({ text: "네." }),
    hearing: (words, final) => {
      if (final) heard.push(words);
    },
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: () => null,
    setState: () => {},
    hush: () => {},
  };
  const talk = new Talk(deps);
  const run = async (until: number) => {
    for (; now <= until; now += 50) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, heard };
}

describe("what a spoken line heard", () => {
  test("the final words of a line", async () => {
    const t = desk(mic("메일 확인해줘"));
    t.talk.toggle(0);
    await t.run(3000);
    expect(t.heard).toEqual(["메일 확인해줘"]);
  });

  test("nothing, when no words came", async () => {
    const t = desk(mic(""));
    t.talk.toggle(0);
    await t.run(NO_SPEECH_MS + 1000);
    expect(t.heard).toEqual([""]);
  });
});
