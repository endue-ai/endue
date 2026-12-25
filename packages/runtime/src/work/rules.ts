/**
 * The person's rules for the command lines Eris runs (ADR 0892), as the settings read them: which
 * lines of what was typed are none. The core reads the rules themselves and leaves such a line out
 * (`crates/desk-work/src/command/rules.rs`), so the person has to hear of it here. A rule is
 * `allow`, `ask` or `deny`, with a colon if they like, then how a command begins.
 */

/** What the empty field shows: rules are written the same in every language. */
export const RULES_EXAMPLE = "allow npm test\nask docker\ndeny git push";
const RULE = /^(?:allow|ask|deny):*\s+\S/iu;

/** The numbers, from 1, of the lines of `text` that hold something that is no rule. */
export function wrongLines(text: string): number[] {
  return text.split("\n").flatMap((line, at) => {
    const said = line.split(";").map((rule) => rule.trim());
    return said.some((rule) => rule && !RULE.test(rule)) ? [at + 1] : [];
  });
}

/** The rules as they are kept: one a line, without what says nothing. */
export function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}
