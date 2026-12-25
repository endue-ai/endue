/** The shell's HUD over other apps (ADR 0604) as `hud.ts` reaches it, and what is done on it. */
import type { HudView } from "./hud-view";

/** What the person did on the HUD: picked choice `n` (from 1), closed it, cleared the marks, began
 * to type her a line (ADR 0982), typed it, turned Listening on or off, pressed her to open the desk,
 * `from` where she stood in the desk's page (ADR 0832), or answered her question `id` with a press
 * (ADR 0920). */
export type HudAct =
  | { act: "pick"; n: number }
  | { act: "close" }
  | { act: "unmark" }
  | { act: "type" }
  | { act: "say"; text: string }
  | { act: "listen" }
  | { act: "open"; from?: { x: number; y: number } }
  | { act: "answer"; id: string; yes: boolean };

/** The shell's HUD; hosts without windows over other apps leave it out. */
export interface HudHost {
  /** Show `view` over other apps; null hides it. */
  show(view: HudView | null): void;
  acts(listener: (act: HudAct) => void): () => void;
}
