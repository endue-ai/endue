/** Her own question heard back by her ear (ADR 0623): it is no answer, and is dropped. */

/** Her own question, heard back: most of a spoken line's words are the question's. */
const ECHO = 2 / 3;

/** Whether `line` is mostly the words of `question`, as the ear hears her from the speaker. */
export function echoes(line: string, question: string): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .trim();
  const [heard, asked] = [plain(line), plain(question)];
  const words = heard.split(/\s+/u).filter(Boolean);
  if (words.length >= 2) {
    const known = new Set(asked.split(/\s+/u));
    return words.filter((w) => known.has(w)).length >= words.length * ECHO;
  }
  // Chinese and Japanese go without spaces: by their characters. One other word is no echo.
  const chars = [...heard.replace(/\s+/gu, "")];
  if (chars.length < 3 || !/[぀-ヿ㐀-鿿]/u.test(heard)) return false;
  return chars.filter((c) => asked.includes(c)).length >= chars.length * ECHO;
}
