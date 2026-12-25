/**
 * Eris at rest over other apps (ADR 0832): her HUD (ADR 0604) no longer hides when nothing happens.
 * While the person works in another app it hangs from the top of the display as her island
 * (ADR 0846): she herself and a dot for each agent at work and for the questions that wait; under
 * the pointer it says how she stands in one sentence: at rest; at work, with who works (the agents
 * her handed work goes to, by name, or she herself) and how much of that work has ended; or
 * waiting for the person, with whose question it is, or how many wait. A press on her opens the
 * desk from where she stands (`shell/bloom.ts`). It shows only where her HUD may (`desk.eris.hud`)
 * and `desk.eris.island` is not off; Listening has no say in it. Pure: `hud.ts` asks it what to
 * show when her turn, her promises and her marks show nothing, and the desk's own page reads the
 * same standing and the same sentence (`standingOf`, `standingLine`) for where it shows her.
 */
import type { Language } from "@endue-ai/bridge";
import { formatColor, parseColor } from "@endue-ai/ui/theme";
import type { DeskState } from "../shell/state";
import type { Ask } from "./asks";
import { erisText } from "./copy";
import type { Helper } from "./delegation";
import type { EarState } from "./ear-state";
import { busy } from "./handed";
import type { HudView } from "./hud-view";
import type { IslandWork } from "./island-work";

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
  /** How many pieces of handed work go now: a dot each on her island (ADR 0846). */
  going: number;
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
    going: going.length,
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
  /** What goes on, a row each (`island-work.ts`); only her island over other apps lists it. */
  work?: IslandWork[];
  /** How much more goes on than `work` lists. */
  more?: number;
}

export const islandNow = (
  lang: Language,
  s: Work,
  asks: readonly Pick<Ask, "from">[] = [],
): IslandNow => {
  const standing = standingOf(s, asks);
  return { standing, ...standingLine(lang, standing) };
};

/**
 * What every view of her island carries beside its own words (ADR 0846): how many agents work and
 * how many questions wait, a dot each, and her gold with its deep tone as the theme in force has
 * them, since the island's page reads no theme of its own.
 */
export interface IslandSide {
  working: number;
  waiting: number;
  gold?: string;
  deep?: string;
}

export interface IslandDeps {
  /** `desk.eris.island` is not off, and neither is `desk.eris.hud`. */
  on(): boolean;
  /** How she stands now, in the desk's language (`islandNow`). */
  now(): IslandNow;
  /** Her gold and its deep tone in the theme in force; blank ones are left out. */
  tint?(): { gold: string; deep: string };
  /** Whether Listening hears now (`ear-state.ts`). */
  ear?(): EarState;
}

/** A theme's colour as the island's page takes one, a hex or its red, green, blue and alpha in
 * numbers, whatever way the theme wrote it; blank for what is no colour. */
export const plainColour = (value: string): string => {
  const colour = parseColor(value);
  return colour ? formatColor(colour) : "";
};

/** `view` with the island's side; nothing to show stays nothing. */
export function withSide(view: HudView | null, island: IslandDeps | undefined): HudView | null {
  if (!view || !island) return view;
  const { going, waiting } = island.now().standing;
  const { gold, deep } = island.tint?.() ?? { gold: "", deep: "" };
  const side = { working: going, waiting, ...(gold ? { gold } : {}), ...(deep ? { deep } : {}) };
  // Her ear through her turn too: while Listening is on the island stays down as one shape (ADR 0918).
  const ear = view.ear ?? island.ear?.();
  return { ...view, side, ...(ear ? { ear } : {}) };
}

/** What the island shows at rest; null where it is off, and the HUD hides as before. */
export function restView(island: IslandDeps | undefined, lang: string): HudView | null {
  if (!island?.on()) return null;
  const { standing, line, detail, work, more } = island.now();
  const ear = island.ear?.();
  return {
    ring: standing.ring,
    heard: "",
    line,
    follow: 0,
    choices: [],
    lang,
    rest: true,
    ...(detail ? { detail } : {}),
    ...(work?.length ? { work } : {}),
    ...(more ? { more } : {}),
    ...(ear ? { ear } : {}),
  };
}
