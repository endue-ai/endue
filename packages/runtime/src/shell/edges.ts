/**
 * How the desk's edges show what they hold (ADR 0816, ADR 0841). The shell's root says it
 * (`data-edges`) and the stylesheet sends parts aside (`edges.css`). With `eris` (the default) five
 * places stay: the shortcuts and the agents, the launcher and the person, the talk line, the canvas
 * map, the desktops; her seat at the top centre says how the work stands and opens her tasks
 * (`Seat.ts`), and the person's menu holds the notifications and the profiles. With `one` each
 * thing keeps one place and the rail stays: its work tile holds the work, hers too, and its
 * card opens her task panel and the work map; its notifications tile the notifications (the bell
 * stays while the rail does not show it); the shortcut bar opens an app; the top right holds the
 * desktops. `all` keeps every way there. The core's defaults declare it (`core/defaults.ts`);
 * Settings › Appearance writes it.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { underSeat } from "./under-seat";

export const EDGES = "desk.shell.edges";

/** Five places with Eris holding the rest, each thing in one place, or every way there. */
export type Edges = "eris" | "one" | "all";
/** The default first. */
export const EDGE_CHOICES: readonly Edges[] = ["eris", "one", "all"];
const DEFAULT: Edges = "eris";

export const EDGE_SETTINGS: Record<string, SettingContribution> = {
  [EDGES]: {
    kind: "string",
    choices: [...EDGE_CHOICES],
    default: DEFAULT,
    description:
      "How the desk's edges show what they hold (ADR 0816, ADR 0841): `eris` keeps five places (the shortcuts and the agents, the launcher and the person, the talk line, the canvas map, the desktops) and Eris holds the rest: her seat at the top centre says how the work stands and opens her tasks, and the person's menu holds the notifications and the profiles; `one` keeps the rail and each thing in one place (the work in the rail's work tile, Eris's tasks and the work map included; the notifications in the rail; opening an app in the shortcut bar; the desktops at the top right); `all` shows every way there, the status line's bell, the task button over the rail, the work map on the agent bar, the run chips at the bottom, the launcher at the bottom left and the desktop's name at the bottom right.",
  },
};

/** How the edges show what they hold; the default's way with no settings at all. */
export function edgesOf(settings: Pick<Settings, "get"> | undefined): Edges {
  const value = settings?.get?.<unknown>(EDGES);
  return EDGE_CHOICES.find((e) => e === value) ?? DEFAULT;
}

/** Whether each thing has one place now. */
export const oneEdge = (settings: Pick<Settings, "get"> | undefined): boolean =>
  edgesOf(settings) === "one";

/** Whether five places stay and Eris holds the rest (ADR 0841). */
export const erisEdge = (settings: Pick<Settings, "get"> | undefined): boolean =>
  edgesOf(settings) === "eris";

/** Say on `root` how the edges show what they hold, and follow the setting; returns its end. The
 * line of a notice, which the runtime draws, stands last in the column under her seat. */
export function mountEdges(
  root: HTMLElement,
  settings: Pick<Settings, "get" | "onChange">,
): () => void {
  const mark = () => {
    root.dataset.edges = edgesOf(settings);
  };
  mark();
  const line = root.querySelector<HTMLElement>(".desk-status");
  const offs = [
    settings.onChange((keys) => keys.includes(EDGES) && mark()),
    ...(line ? [underSeat(line, "notice")] : []),
  ];
  return () => {
    for (const off of offs) off();
    delete root.dataset.edges;
  };
}
