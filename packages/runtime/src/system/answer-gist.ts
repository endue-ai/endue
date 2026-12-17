/**
 * The line of an agent's answer that says what it came to, for the bubble beside its face and the
 * row of Eris's task: the first of its lines that is not a lead-in, plain. A lead-in is a heading,
 * a line that introduces what follows (it ends with a colon), or a short acknowledgement such as
 * "좋아요, 살펴볼게요." or "Sure, let me check."; code and tables are never the gist. An answer
 * that is all lead-in keeps its first line.
 */

/** A short acknowledgement or promise to look, at a line's start. */
const ACK =
  /^(?:좋아요|좋습니다|네|넵|예|알겠|물론|확인했|확인할게|살펴볼게|살펴보겠|볼게요|보겠습니다|sure|okay|ok\b|got it|great|of course|certainly|absolutely|alright|all right|perfect|let me|i'll|i will|はい|了解|わかりました|好的|当然|d'accord|bien sûr|klar|gerne)/i;

/** The longest an acknowledgement runs; a longer line says more than that. */
const SHORT = 40;

/** A line with its markdown marks taken off. */
function plain(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[*\-+]\s+|\d+[.)]\s+)/, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .trim();
}

function leadIn(raw: string, line: string): boolean {
  if (/^\s*#{1,6}\s/.test(raw)) return true;
  if (/[:：]$/.test(line)) return true;
  return line.length <= SHORT && ACK.test(line);
}

export function answerGist(text: string): string | undefined {
  const lines: { line: string; lead: boolean }[] = [];
  let code = false;
  for (const raw of text.split("\n")) {
    const trimmed = raw.trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      code = !code;
      continue;
    }
    if (code || trimmed.startsWith("|")) continue;
    const line = plain(raw);
    if (line) lines.push({ line, lead: leadIn(raw, line) });
  }
  return (lines.find((l) => !l.lead) ?? lines[0])?.line;
}

/**
 * The line an agent is writing now, for its bubble while it works (ADR 0797): the last of what it
 * has written so far that is not a code fence or a table row, plain.
 */
export function writingLine(text: string): string | undefined {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed || /^(?:```|~~~)/.test(trimmed) || trimmed.startsWith("|")) continue;
    const line = plain(raw);
    if (line) return line;
  }
  return undefined;
}
