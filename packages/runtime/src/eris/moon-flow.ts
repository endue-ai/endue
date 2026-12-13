/**
 * What passes between Eris and each sub-agent at work with her, drawn on the thread from her limb
 * to its face (`scene.ts`), with the errand thread's marks (`errand.css`): `out` while what she
 * asked runs out to it, `there` while it thinks (the thread stills and dims, a ring turns round
 * its face), `back` while its answer runs into her, after which its face goes. At the start of
 * `out` her message itself flies along the thread to the agent, and at the start of `back` its
 * answer flies to her. An agent that asks her something and is answered goes back and out again,
 * so the talk between them shows as it goes.
 */
import type { MoonFace } from "./scene";

export type Leg = "out" | "there" | "back";

/** How long what she asked runs out along the thread before the agent is shown thinking. */
export const OUT_MS = 1400;
/** How long an answer runs back into her before the agent's face goes. */
export const BACK_MS = 1400;
/**
 * How long the message itself takes along the thread, out at the start of `out` and back at the
 * start of `back` (`scene.ts`), and how long it then takes to sink into the face or into her.
 */
export const TRAVEL_MS = 900;
export const LAND_MS = 260;

interface Seen {
  face: MoonFace;
  since: number;
  /** When it stopped working: its answer is on its way back. */
  ended?: number;
}

export class Flows {
  #seen = new Map<string, Seen>();

  /** The moons to draw at `now` for the sub-agents at work, each with the leg it is on. */
  update(working: readonly MoonFace[], now: number): MoonFace[] {
    const ids = new Set(working.map((m) => m.id));
    for (const face of working) {
      const seen = this.#seen.get(face.id);
      if (!seen || seen.ended !== undefined) this.#seen.set(face.id, { face, since: now });
      else seen.face = face;
    }
    for (const [id, seen] of this.#seen) {
      if (ids.has(id)) continue;
      seen.ended ??= now;
      if (now - seen.ended >= BACK_MS) this.#seen.delete(id);
    }
    return [...this.#seen.values()].map(({ face, since, ended }) => ({
      ...face,
      leg: ended !== undefined ? "back" : now - since < OUT_MS ? "out" : "there",
      legMs: now - (ended ?? since),
    }));
  }
}
