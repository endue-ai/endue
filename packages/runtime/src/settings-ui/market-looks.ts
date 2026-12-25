/**
 * The kinds Settings › Market lists, in the order of its groups, and how a look the market installed
 * (a theme or a design system) is put in force, read back and given up for the endue one (ADR 0107).
 */
import type { MarketListing } from "@endue-ai/bridge";

export type Kind = MarketListing["entry"]["kind"];
export const KINDS: Kind[] = ["view", "pack", "app", "theme", "design-system"];

/** How a look the market installed is put in force, read back and given up for the endue one. */
export interface Look {
  setting: string;
  use: string;
  reset: string;
}
export const LOOKS: Partial<Record<Kind, Look>> = {
  theme: { setting: "desk.theme.active", use: "desk.theme.use", reset: "desk.theme.default" },
  "design-system": {
    setting: "desk.design.active",
    use: "desk.design.use",
    reset: "desk.design.default",
  },
};
