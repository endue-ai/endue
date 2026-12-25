/**
 * Eris's check before she says a task is done (JV-26, ADR 0671): each part of the person's request
 * with its state and evidence, as the brain gives them to `desk.eris.check`. The core asks the
 * brain to check a turn that changed something before her words reach the person; the desk shows
 * the parts on her card (`turn-checked.ts`), counts the check for the quality page (ADR 0665) and
 * answers the brain what to say. The switch is the desk's `desk.eris.check`; only the person
 * changes it.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const CHECK_COMMAND = "desk.eris.check";
export const CHECK_SETTING = "desk.eris.check";
/** The most parts one check holds. */
export const MAX_PARTS = 12;
const PART_MAX = 200;
const EVIDENCE_MAX = 300;

export const STATES = ["met", "fixed", "missing"] as const;
export type PartState = (typeof STATES)[number];

export interface Part {
  part: string;
  state: PartState;
  evidence?: string;
}

/** What the brain reads of `desk.eris.check`; the errands copy it (`tests/errands/desk.rs`). */
export const CHECK_TOOL = {
  description:
    "Before you say that a task which changed something is done, check it against what the person asked: give each part of the request with its state (met: what a tool answered shows it; fixed: it was missed and you did it now; missing: it is not done) and the evidence, such as what a tool answered, what you read back or a line of a brief you wrote with its sources. Call it again with every part after you fix one. It answers how many parts are missing and what to say: never that a missing part is done.",
  args: {
    type: "object",
    properties: {
      parts: {
        type: "array",
        minItems: 1,
        maxItems: MAX_PARTS,
        items: {
          type: "object",
          properties: {
            part: { type: "string", minLength: 1, maxLength: PART_MAX },
            state: { type: "string", enum: [...STATES] },
            evidence: { type: "string", maxLength: EVIDENCE_MAX },
          },
          additionalProperties: false,
          required: ["part", "state"],
        },
      },
    },
    additionalProperties: false,
    required: ["parts"],
  },
  readOnly: true,
};

export const CHECK_SETTINGS: Record<string, SettingContribution> = {
  [CHECK_SETTING]: {
    kind: "boolean",
    default: true,
    description:
      "Before Eris says a task that changed something is done, she checks each part of what you asked against what her tools answered, fixes a missed part once when she can and says plainly what is missing (ADR 0671). Off, she answers as soon as she is done.",
  },
};

export const checksOn = (s: Pick<Settings, "get">) => s.get<unknown>(CHECK_SETTING) !== false;

const cut = (text: string, max: number) => [...text.trim()].slice(0, max).join("");

/** The parts a call gives, made safe: known states, words cut to length, at most `MAX_PARTS`. */
export function partsOf(args: unknown): Part[] {
  const given = (args as { parts?: unknown } | null)?.parts;
  if (!Array.isArray(given)) return [];
  const parts: Part[] = [];
  for (const item of given) {
    const { part, state, evidence } = (item ?? {}) as Record<string, unknown>;
    if (typeof part !== "string" || !part.trim()) continue;
    if (!STATES.includes(state as PartState)) continue;
    const said = typeof evidence === "string" ? cut(evidence, EVIDENCE_MAX) : "";
    parts.push({
      part: cut(part, PART_MAX),
      state: state as PartState,
      ...(said ? { evidence: said } : {}),
    });
    if (parts.length === MAX_PARTS) break;
  }
  return parts;
}

const keyOf = (part: string) => part.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** A later check over an earlier one: each part by its words, the later state winning. */
export function mergeParts(before: readonly Part[], after: readonly Part[]): Part[] {
  const merged = new Map(before.map((p) => [keyOf(p.part), p]));
  for (const part of after) merged.set(keyOf(part.part), part);
  return [...merged.values()].slice(0, MAX_PARTS);
}

/** Whether the check found a gap: a part fixed or still missing. */
export const gapIn = (parts: readonly Part[]) => parts.some((p) => p.state !== "met");

/** What `desk.eris.check` answers the brain: how many parts, the missing ones, what to say. */
export function answerOf(parts: readonly Part[]): {
  parts: number;
  missing: string[];
  say: string;
} {
  const missing = parts.filter((p) => p.state === "missing").map((p) => p.part);
  if (parts.length === 0)
    return {
      parts: 0,
      missing,
      say: "No part was given: call it again with each part of the request and its state.",
    };
  const say = missing.length
    ? "Fix a missing part once if you can and call this again with every part. Otherwise say plainly what is done and what is missing, never that the task is done, and end with one short sentence on what you checked."
    : "Every part is met. Say what you did, and end with one short sentence on what you checked.";
  return { parts: parts.length, missing, say };
}
