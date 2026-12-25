/**
 * An agent's whole answer as its bubble shows it when opened in place (ADR 0796): read as her own
 * answers are (`eris/prose.ts`), so paragraphs, lists, code, quotes and tables keep their shape, a
 * heading reads as a strong line, inline code and bold keep their marks, and a link reads as its
 * words. Text only: nothing in it runs or navigates.
 */
import { prose } from "../eris/prose";

/** The longest answer drawn in a bubble; the rest is in the agent's window. */
export const SAID_TEXT = 4000;

/** The blocks of `text`, cut at `SAID_TEXT` characters. */
export function saidBlocks(text: string): HTMLElement[] {
  const cut = text.length > SAID_TEXT ? `${text.slice(0, SAID_TEXT)}…` : text;
  return prose(document, cut);
}
