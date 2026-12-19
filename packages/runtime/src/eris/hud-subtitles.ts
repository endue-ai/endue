/**
 * Live subtitles as her HUD shows them (ADR 0832): the app they hear, its process for the shell to
 * stand the HUD under its window, and at most two lines, the newest last.
 */

/**
 * A subtitle line: its words in the desk's language, or as heard while their translation comes
 * (`pending`); a question, one asked to the person (`you`), and the person's own words (`mine`).
 */
export interface HudSubtitleLine {
  text: string;
  pending?: boolean;
  asked?: "question" | "you";
  mine?: boolean;
}

export interface HudSubtitles {
  app: string;
  pid?: number;
  lines: HudSubtitleLine[];
}
