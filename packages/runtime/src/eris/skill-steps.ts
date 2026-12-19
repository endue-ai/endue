/**
 * A skill's steps as the core says them and as a protocol keeps them (ADR 0833): computer.steps.*
 * speaks `ComputerStep`, `desk.eris.protocols` keeps `ActStep` with its blank. Which way of hers is
 * worth offering to keep, the draft the card after "done" starts from, and a step fixed from the
 * trail of the turn that found its element again. Pure.
 */
import type { ComputerStep } from "@endue-ai/bridge";
import type { ActStep, Blank, Protocol, Step } from "./protocols";
import { guessBlanks } from "./skill-blanks";

/** A way of hers is offered when it did at least this many things besides opening apps. */
export const KEEP_FROM = 2;

/** A step from the core, as a protocol keeps it. */
export function actOf(step: ComputerStep): ActStep {
  return {
    kind: "act",
    act: step.act,
    app: step.app,
    name: step.name,
    ...(step.role ? { role: step.role } : {}),
    ...(step.title ? { title: step.title } : {}),
    ...(step.value !== undefined ? { value: step.value } : {}),
    ...(step.keys?.length ? { keys: step.keys } : {}),
  };
}

/** A kept step as the core takes it: no blank, its value filled. */
export function computerOf(step: ActStep): ComputerStep {
  return {
    act: step.act,
    app: step.app,
    name: step.name,
    ...(step.role ? { role: step.role } : {}),
    ...(step.title ? { title: step.title } : {}),
    ...(step.value !== undefined ? { value: step.value } : {}),
    ...(step.keys?.length ? { keys: step.keys } : {}),
  };
}

/** Whether a trail is a way worth keeping: every act written as a step, and enough of them. */
export function keepable(trail: { steps: readonly ComputerStep[]; left: number }): boolean {
  return trail.left === 0 && trail.steps.filter((s) => s.act !== "open").length >= KEEP_FROM;
}

/** What the card after "done" (or after her offer) shows: the steps, the blanks, what was left. */
export interface Draft {
  steps: ActStep[];
  blanks: Blank[];
  /** What she saw but could not write down (a password, a drag). */
  left: number;
  /** Where the steps came from: the person shown once, or a way of hers. */
  from: "watched" | "hers";
}

export function draftOf(steps: readonly ComputerStep[], left: number, from: Draft["from"]): Draft {
  const guessed = guessBlanks(steps.map(actOf));
  return {
    steps: guessed.steps.filter((s): s is ActStep => s.kind === "act"),
    blanks: guessed.blanks,
    left,
    from,
  };
}

/** The draft with step `i`'s value made a blank named `name` (shown as it was), or fixed again. */
export function withBlank(draft: Draft, i: number, name: string | undefined): Draft {
  const step = draft.steps[i];
  if (step?.act !== "set") return draft;
  const before = step.blank;
  const steps = draft.steps.map((s, at): ActStep => {
    if (at !== i) return s;
    const { blank: _old, ...fixed } = s;
    return name ? { ...fixed, blank: name } : fixed;
  });
  const used = new Set(steps.flatMap((s) => (s.blank ? [s.blank] : [])));
  const blanks = draft.blanks
    .map((b) => (b.name === before && name ? { ...b, name } : b))
    .filter((b) => used.has(b.name));
  if (name && !blanks.some((b) => b.name === name))
    blanks.push({ name, kind: "text", example: step.value ?? "" });
  return { ...draft, steps, blanks };
}

/** The step of `trail` that did what the gone step did: the last of its app and its act. */
export function fixOf(trail: readonly ComputerStep[], gone: ActStep): ComputerStep | undefined {
  return [...trail].reverse().find((s) => s.app === gone.app && s.act === gone.act);
}

/** `protocol` with step `i` naming the element `found` names; its value and blank stay. */
export function repaired(protocol: Protocol, i: number, found: ComputerStep): Protocol {
  const steps = protocol.steps.map((step, at): Step => {
    if (at !== i || step.kind !== "act") return step;
    const { role: _role, title: _title, ...rest } = step;
    return {
      ...rest,
      ...(found.role ? { role: found.role } : {}),
      ...(found.title ? { title: found.title } : {}),
    };
  });
  return { ...protocol, steps };
}
