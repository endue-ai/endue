/**
 * Live subtitles as her HUD shows them (ADR 0850): the app they hear, its process for the shell to
 * stand the HUD under its window, and at most two lines, the newest last. Under them, what the
 * person promised in the call and what is being done about it (ADR 0951).
 */
import type { IslandWork } from "./island-work";

/**
 * A subtitle line: its words in the desk's language, or as heard while their translation comes
 * (`pending`); a question, one asked to the person (`you`), and the person's own words (`mine`), hers
 * in a call she makes for them (`hers`, ADR 0966), or the other's, by name, in a call of two (`who`).
 */
export interface HudSubtitleLine {
  text: string;
  pending?: boolean;
  asked?: "question" | "you";
  mine?: boolean;
  hers?: true;
  who?: string;
}

export interface HudSubtitles {
  app: string;
  pid?: number;
  lines: HudSubtitleLine[];
  work?: IslandWork[];
}
