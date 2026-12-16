/**
 * Who the next line on the talk line goes to (ADR 0460, after ADR 0407): Eris by default, or the
 * agent the person chose, on the agent bar, by its floating profile (`agent-floats.ts`), in the talk
 * line's list (`@`, talk-choices.ts) or with `Alt+Up`. It never follows a window: what the desk
 * shows reaches Eris as it always has (`desk-view.ts`), and an agent at work shows the windows it
 * looks at with a link of its own (`agent-links.ts`). The choice is `talkTo` in the store, the view
 * that opens the agent's window; an agent the desk no longer lists, whose profile was put away, or
 * that cannot take a line (`canTake`, ADR 0729, ADR 0775) gives Eris.
 */
import { type AgentRef, agentOfView, knownAgent } from "./agent-ref";
import type { DeskState } from "./state";

export type TalkAddress =
  | { kind: "eris" }
  /**
   * An agent: an endue agent (`endue-agent:<id>`), an agent of the directory (`agent:<id>`) or a
   * local agent (`local:<id>`), `view` opening its window.
   */
  | { kind: "agent"; agent: string; local: boolean; view: string };

export const ERIS: TalkAddress = { kind: "eris" };

/**
 * Whether the talk line can hand agent `ref` a line (ADR 0729, ADR 0775): a local agent runs it
 * (`desk.agents.ask`), and an endue agent takes it into its latest conversation (`talk-send.ts`),
 * both with no window opened. An agent of the directory is written to in its own window, so the
 * line never goes there: it would have nowhere to arrive.
 */
export const canTake = (ref: AgentRef): boolean => ref.kind === "local" || ref.kind === "endue";

/** The address of agent `ref`. */
export const addressOf = (ref: AgentRef): TalkAddress => ({
  kind: "agent",
  agent: ref.id,
  local: ref.kind === "local",
  view: ref.view,
});

/** The address a view gives: an agent's window is that agent, anything else Eris. */
export function addressOfView(view: string | null | undefined): TalkAddress {
  const ref = agentOfView(view);
  return ref ? addressOf(ref) : ERIS;
}

/** Where a window is: the desktop it is on, or `drawer`; undefined once it is closed. */
export function whereIs(s: DeskState, id: string): string | undefined {
  for (const [desktop, windows] of Object.entries(s.wm.windows)) {
    if (windows.some((w) => w.id === id)) return desktop;
  }
  return s.drawer.some((d) => d.placement?.id === id || d.id === id) ? "drawer" : undefined;
}

/**
 * The address now: the agent chosen while it floats, the desk lists it and it can take a line,
 * else Eris.
 */
export function currentAddress(s: DeskState): TalkAddress {
  const ref = agentOfView(s.talkTo);
  if (!ref || !canTake(ref) || !knownAgent(s, ref)) return ERIS;
  return s.floats.some((f) => f.view === ref.view) ? addressOf(ref) : ERIS;
}

/**
 * Eris, then the floating agents that can take a line, in the order they were called up: what
 * `Alt+Up` goes through.
 */
export function cycleOf(s: DeskState): TalkAddress[] {
  const floating = s.floats.flatMap((f) => {
    const ref = agentOfView(f.view);
    return ref && canTake(ref) && knownAgent(s, ref) ? [addressOf(ref)] : [];
  });
  return [ERIS, ...floating];
}

/** The address after the current one in `cycleOf`, as a `talkTo`. */
export function nextTalkTo(s: DeskState): string | null {
  const all = cycleOf(s);
  const now = currentAddress(s);
  const at = all.findIndex((a) => sameAddress(a, now));
  const next = all[(at + 1) % all.length] ?? ERIS;
  return next.kind === "agent" ? next.view : null;
}

export const sameAddress = (a: TalkAddress, b: TalkAddress) =>
  JSON.stringify(a) === JSON.stringify(b);
