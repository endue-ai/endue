/**
 * Eris at rest over other apps (ADR 0832): her HUD (ADR 0604) no longer hides when nothing happens.
 * While the person works in another app it stays at the top as a small island that says how she
 * stands in one sentence: at rest, at work (a task of hers runs, or work she handed to an agent
 * goes), or waiting for the person, with how many of her questions wait. A press on it opens the
 * desk from where it stands (`shell/bloom.ts`). It shows only where her HUD may (`desk.eris.hud`)
 * and `desk.eris.island` is not off; Listening has no say in it. Pure: `hud.ts` asks it what to
 * show when her turn, her promises and her marks show nothing, and the desk's own page can read
 * the same standing (`atWork`, `restView`) for where it shows her.
 */
import type { DeskState } from "../shell/state";
import { busy } from "./handed";
import type { HudView } from "./hud";

export const ISLAND_SETTING = "desk.eris.island";

/** A task of hers runs, or work she handed to an agent still goes. */
export const atWork = (s: Pick<DeskState, "erisTasks" | "helpers">): boolean =>
  s.erisTasks.some((t) => t.state === "running") || s.helpers.some(busy);

export interface IslandDeps {
  /** `desk.eris.island` is not off, and neither is `desk.eris.hud`. */
  on(): boolean;
  /** How many of her questions wait for the person (ADR 0621). */
  waiting(): number;
  /** A task of hers runs, or work she handed to an agent still goes. */
  working(): boolean;
}

/** What the island shows at rest; null where it is off, and the HUD hides as before. */
export function restView(island: IslandDeps | undefined, lang: string): HudView | null {
  if (!island?.on()) return null;
  const waiting = Math.max(0, Math.floor(island.waiting()));
  return {
    ring: waiting > 0 ? "asking" : island.working() ? "working" : "rest",
    heard: "",
    line: "",
    follow: 0,
    choices: [],
    lang,
    rest: true,
    ...(waiting > 0 ? { waiting } : {}),
  };
}
