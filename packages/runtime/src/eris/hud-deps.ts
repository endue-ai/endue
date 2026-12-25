/** What Eris's HUD over other apps (`hud.ts`, ADR 0604) is given by the desk it runs on. */
import type { Language } from "@endue-ai/bridge";
import type { AskedView } from "./ask-press";
import type { FarView } from "./far";
import type { HudHost } from "./hud-host";
import type { HudMark, HudTimerView, HudView } from "./hud-view";
import type { IslandDeps } from "./island";
import type { HandsFreeHeard } from "./talk-types";

/** Her promises, as the HUD reads them (`promise/hub.ts`). */
export interface HudPromises {
  timers(): readonly HudTimerView[];
  card(now: number): { line: string; until: number; done?: boolean } | undefined;
  /** What she did waits for a press of the person's own. */
  readonly theirs?: boolean;
}

export interface HudDeps {
  host?: HudHost;
  /** Listening is on and `desk.eris.hud` is not off. */
  on(): boolean;
  lang(): Language;
  clock: { now(): number; after(ms: number, callback: () => void): () => void };
  /** Hear a choice picked on the HUD as its number said. */
  hear?(n: number): Promise<HandsFreeHeard | undefined>;
  /** Show what a picked choice ended with, as a heard line's. */
  shown?(line: string, mark: HudMark): void;
  /** The follow-up window's length in milliseconds (`desk.eris.follow-up`). */
  windowMs?(): number;
  /** Her promises' timers and card. */
  promises?: HudPromises;
  /** `desk.eris.hud` is not off: her promises show with Listening off too. */
  allowed?(): boolean;
  /** How many teaching marks stay on the screen, and clearing them (ADR 0787). */
  marks?(): number;
  unmark?(): void;
  /** The person begins to type a line on the island. */
  begin?(): void;
  /** Send her a line typed on the island, as one typed on the desk; settles as its turn ends. */
  say?(text: string): Promise<unknown>;
  /** Turn Listening on or off. */
  listen?(): void;
  /** She answers on the screen only: her line stays long enough to read (ADR 0788). */
  reading?(): boolean;
  /** Her work in an app behind the person's, in words, with its window's picture (ADR 0830). */
  behind?(): { text: string; picture?: string } | undefined;
  /** What she shows at rest over other apps (ADR 0832); without it the HUD hides at rest. */
  island?: IslandDeps;
  /** The desk's own page: her turn's view, or null, without a window's picture (ADR 0871). */
  desk?(view: HudView | null): void;
  /** Her question in front, as the island shows it, and its buttons (ADR 0920). */
  asking?(): AskedView | undefined;
  /** A request from away (ADR 0960): what shows of it now, in place of everything else; closing the
   * island ends it. */
  far?: { view(): FarView | undefined; clear(): void };
  /** The line a press on question `id`'s button types for the person; none once it left the front. */
  answer?(id: string, yes: boolean): string | undefined;
  /** The words of choice `n` (from 1) her question in front offers, where it offers any. */
  choice?(n: number): string | undefined;
}
