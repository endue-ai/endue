/**
 * Each thing in one place on the desk's edges (ADR 0816). The edges grew a second way to the same
 * thing: the notifications in the status line's bell and the rail, the work in four places (Fleet
 * on the agent bar, Eris's task button over the rail, the rail's work tile, the run chips at the
 * bottom), opening an app at the top left and the bottom left, the desktop in front named at the
 * top right and the bottom right. With `one` (the default) the shell's root says so
 * (`data-edges`) and each thing keeps one place (`edges.css`): the rail's work tile holds the work,
 * hers and Fleet's too, and its card opens her task panel and Fleet; the rail's notifications tile
 * the notifications (the bell stays while the rail does not show it); the shortcut bar opens an
 * app; the top right holds the desktops. `all` keeps every way there. The core's defaults declare
 * it (`core/defaults.ts`); Settings › Appearance writes it.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const EDGES = "desk.shell.edges";

/** Each thing in one place, or every way there as before. */
export type Edges = "one" | "all";
export const EDGE_CHOICES: readonly Edges[] = ["one", "all"];

export const EDGE_SETTINGS: Record<string, SettingContribution> = {
  [EDGES]: {
    kind: "string",
    choices: [...EDGE_CHOICES],
    default: "one",
    description:
      "How the desk's edges show what they hold (ADR 0816): `one` keeps each thing in one place (the work in the rail's work tile, Eris's tasks and Fleet included; the notifications in the rail; opening an app in the shortcut bar; the desktops at the top right), `all` shows every way there, the status line's bell, the task button over the rail, Fleet on the agent bar, the run chips at the bottom, the launcher at the bottom left and the desktop's name at the bottom right.",
  },
};

/** How the edges show what they hold; each thing in one place, with no settings at all. */
export function edgesOf(settings: Pick<Settings, "get"> | undefined): Edges {
  const value = settings?.get<unknown>(EDGES);
  return EDGE_CHOICES.find((e) => e === value) ?? "one";
}

/** Whether each thing has one place now. */
export const oneEdge = (settings: Pick<Settings, "get"> | undefined): boolean =>
  edgesOf(settings) === "one";

/** Say on `root` how the edges show what they hold, and follow the setting; returns its end. */
export function mountEdges(
  root: HTMLElement,
  settings: Pick<Settings, "get" | "onChange">,
): () => void {
  const mark = () => {
    root.dataset.edges = edgesOf(settings);
  };
  mark();
  const off = settings.onChange((keys) => keys.includes(EDGES) && mark());
  return () => {
    off();
    delete root.dataset.edges;
  };
}
