import type { LocalAgentRun } from "@endue-ai/bridge";

/** The ids of Eris's sub-agents at work (fleet.ts): one moon each. */
export { workingIds as workingMoons } from "./fleet";

const TAU = 2 * Math.PI;
const HOME = 0.65;

export function fleetOf(
  runs: readonly Pick<LocalAgentRun, "runId" | "state" | "caller">[],
  delegated: readonly string[],
): string[] {
  return runs
    .filter(
      (run) =>
        run.state === "running" && (run.caller === "agent:eris" || delegated.includes(run.runId)),
    )
    .map((run) => run.runId);
}

interface Moon {
  id: string;
  slot: number;
  since: number;
}

export class Slots {
  #moons = new Map<string, Moon>();
  update(ids: readonly string[], now: number): Moon[] {
    const current = new Set(ids);
    for (const id of this.#moons.keys()) if (!current.has(id)) this.#moons.delete(id);
    const used = new Set(Array.from(this.#moons.values(), (moon) => moon.slot));
    for (const id of ids) {
      if (this.#moons.has(id)) continue;
      let slot = 0;
      while (used.has(slot)) slot++;
      this.#moons.set(id, { id, slot, since: now });
      used.add(slot);
    }
    return [...this.#moons.values()];
  }
}

/** The stations' angles in degrees, 0 to her right and growing downward, in the order they fill. */
const STATIONS = [0, 180, -28, 208, 28, 152, -56, 236, 56, 124];

/** How long the faces beside her take to go once round her. */
export const ORBIT_MS = 60_000;

/**
 * Where a sub-agent's face is while it works with her and has no window on screen: on a wide,
 * slow orbit just past her cloud, so the thread between them shows (`moon-flow.ts`). The faces
 * keep their places on it, right first then left, a step further round each time, past ten on a
 * wider ring, and all go round together. Reduced motion holds them at their places.
 */
export function stationPose({ slot }: Moon, now: number, reduced: boolean) {
  const turn = reduced ? 0 : (TAU * now) / ORBIT_MS;
  const angle = (STATIONS[slot % STATIONS.length] ?? 0) * (Math.PI / 180) + turn;
  const radius = slot < STATIONS.length ? 128 : 160;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), z: 0, scale: 1 };
}

export class Dysnomia {
  #angle = HOME;
  #entry = HOME;
  #thinking = false;
  #since = 0;
  at(thinking: boolean, now: number, reduced: boolean) {
    if (thinking !== this.#thinking) {
      this.#since = now;
      this.#entry = this.#angle;
      this.#thinking = thinking;
    }
    const age = now - this.#since;
    if (reduced) this.#angle = HOME;
    else if (thinking) this.#angle = this.#entry - (TAU * age) / 6600;
    else {
      const delta = Math.atan2(Math.sin(this.#entry - HOME), Math.cos(this.#entry - HOME));
      const t = Math.min(1, age / 660);
      this.#angle = HOME + delta * (1 - t * t * (3 - 2 * t));
    }
    const a = this.#angle;
    return { x: 65 * Math.cos(a), y: 50 * Math.sin(a), z: 18 * Math.sin(a), scale: 1 };
  }
}
