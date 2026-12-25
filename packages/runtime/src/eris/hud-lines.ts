/**
 * Her lines on the desk reach her HUD over other apps as well (ADR 0604): the words heard so far,
 * what a heard line ended with, her reply and her failed turn's sentence.
 */
import type { HandsFreeHeard } from "./talk-types";

type Mark = NonNullable<HandsFreeHeard["mark"]>;

type Lines = {
  hearing(words: string): void;
  shown(line: string, mark: Mark): void;
  say(line: string): boolean;
  fail(line: string, ...rest: never[]): void;
};

/** What of the HUD (`hud.ts`) her lines reach. */
export interface HudLines {
  hearing(words: string): void;
  shown(line: string, mark: Mark): void;
  said(text: string, problem?: boolean): void;
}

/** `said`, whose lines reach `hud` as well. */
export function withHud<T extends Lines>(said: T, hud: HudLines): T {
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
