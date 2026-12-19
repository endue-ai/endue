/**
 * Eris at rest over other apps (ADR 0832): her HUD (ADR 0604) no longer hides when nothing happens.
 * While the person works in another app it stays at the top as a small island that says how she
 * stands in one sentence: at rest; at work, with who works (the agents her handed work goes to, by
 * name, or she herself) and how much of that work has ended; or waiting for the person, with whose
 * question it is, or how many wait. A press on it opens the desk from where it stands
 * (`shell/bloom.ts`). It shows only where her HUD may (`desk.eris.hud`) and `desk.eris.island` is
 * not off; Listening has no say in it. Pure: `hud.ts` asks it what to show when her turn, her
 * promises and her marks show nothing, and the desk's own page reads the same standing and the
 * same sentence (`standingOf`, `standingLine`) for where it shows her.
 */
import type { Language } from "@endue-ai/bridge";
import type { DeskState } from "../shell/state";
import type { Ask } from "./asks";
import { erisText } from "./copy";
import type { Helper } from "./delegation";
import { busy } from "./handed";
import type { HudView } from "./hud";

export const ISLAND_SETTING = "desk.eris.island";
/** More agents at work than this are counted, not named. */
export const NAMED = 2;

type Work = Pick<DeskState, "erisTasks" | "helpers">;
const OVER = new Set<Helper["state"]>(["done", "failed", "stopped", "interrupted"]);

/** A task of hers runs, or work she handed to an agent still goes. */
export const atWork = (s: Work): boolean =>
  s.erisTasks.some((t) => t.state === "running") || s.helpers.some(busy);

/** How she stands: what the island says, and what the desk's own page shows of her. */
export interface Standing {
  ring: "rest" | "working" | "asking";
  /** The agents whose handed work goes, by name, each once, in the order the work was given. */
  who: string[];
  /** The handed work that goes, with the rest of its batches: how many pieces, how many ended. */
  total: number;
  done: number;
  /** How many of her questions wait, and whose the one in front is when it is not her own. */
  waiting: number;
  asker?: string;
}

/** How she stands with the desk's work as `s` has it and the questions that wait, the front first. */
export function standingOf(s: Work, asks: readonly Pick<Ask, "from">[] = []): Standing {
  const going = s.helpers.filter(busy);
  const batches = new Set(going.map((h) => h.batch));
  const pieces = s.helpers.filter((h) => batches.has(h.batch));
  // The store lists the newest first; the names read in the order the work was given.
  const who = [...new Set(going.map((h) => h.name).reverse())];
  const asker = asks[0]?.from;
  return {
    ring: asks.length > 0 ? "asking" : atWork(s) ? "working" : "rest",
    who,
    total: pieces.length,
    done: pieces.filter((h) => OVER.has(h.state)).length,
    waiting: asks.length,
    ...(asker ? { asker } : {}),
  };
}

/** Her standing in one sentence, with what goes after it in fewer words when there is more. */
export function standingLine(lang: Language, st: Standing): { line: string; detail?: string } {
  if (st.ring === "asking") {
    if (st.waiting === 1 && st.asker)
      return { line: erisText(lang, "island.askingBy", { name: st.asker }) };
    return { line: erisText(lang, "island.asking", { count: st.waiting }) };
  }
  if (st.ring === "rest") return { line: erisText(lang, "island.rest") };
  const count = st.who.length;
  const line =
    count === 0
      ? erisText(lang, "island.working")
      : count > NAMED
        ? erisText(lang, "island.workingMany", { count })
        : erisText(lang, "island.workingBy", {
            names: new Intl.ListFormat(lang, { type: "conjunction" }).format(st.who),
            count,
          });
  if (st.total < 2) return { line };
  return { line, detail: erisText(lang, "island.done", { done: st.done, total: st.total }) };
}

/** How she stands now and that in words: what the island and the desk's own page both show. */
export interface IslandNow {
  standing: Standing;
  line: string;
  detail?: string;
}

export const islandNow = (
  lang: Language,
  s: Work,
  asks: readonly Pick<Ask, "from">[] = [],
): IslandNow => {
  const standing = standingOf(s, asks);
  return { standing, ...standingLine(lang, standing) };
};

export interface IslandDeps {
  /** `desk.eris.island` is not off, and neither is `desk.eris.hud`. */
  on(): boolean;
  /** How she stands now, in the desk's language (`islandNow`). */
  now(): IslandNow;
}

/** What the island shows at rest; null where it is off, and the HUD hides as before. */
export function restView(island: IslandDeps | undefined, lang: string): HudView | null {
  if (!island?.on()) return null;
  const { standing, line, detail } = island.now();
  return {
    ring: standing.ring,
    heard: "",
    line,
    follow: 0,
    choices: [],
    lang,
    rest: true,
    ...(detail ? { detail } : {}),
    ...(standing.waiting > 0 ? { waiting: standing.waiting } : {}),
  };
}
