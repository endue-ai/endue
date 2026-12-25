/** The first things an app's data says, for a person who is asked to open it (ADR 0964). Pure. */
import type { Data } from "./side";

const MOST = 3;
const LONGEST = 20;

/** The first words an item says: its text, or a field's that is one. */
function wordsOf(item: unknown): string | undefined {
  if (typeof item === "string") return item.replace(/[*_`<>[\]\s]+/gu, " ").trim() || undefined;
  if (typeof item !== "object" || item === null) return undefined;
  const [first] = Object.entries(item)
    .filter(([name]) => name !== "id")
    .flatMap(([, value]) => wordsOf(value) ?? []);
  return first;
}

const short = (words: string): string => {
  const letters = [...words];
  return letters.length > LONGEST
    ? `${letters
        .slice(0, LONGEST - 1)
        .join("")
        .trim()}…`
    : words;
};

/** "우유, 달걀, 대파 …"; undefined where it says nothing yet. */
export function fewOf(data: Data): string | undefined {
  const all = Object.values(data).flatMap((value) =>
    (Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split("\n")
        : [value]
    ).flatMap((item) => wordsOf(item) ?? []),
  );
  if (all.length === 0) return undefined;
  return `${all.slice(0, MOST).map(short).join(", ")}${all.length > MOST ? " …" : ""}`;
}
