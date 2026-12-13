import type { LocalAgentRun } from "@endue-ai/bridge";

/** The ids of Eris's sub-agents at work (fleet.ts): one moon each. */
export { workingIds as workingMoons } from "./fleet";

const TAU = 2 * Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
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

/**
 * Where a sub-agent's face waits while it works with her: a station just past her cloud, so the
 * thread between them shows (`moon-flow.ts`). Stations fan out from her sides, right first then
 * left, a step further round each time; past ten a second ring. Each face bobs a little, out of
 * step with the others; reduced motion keeps it still.
 */
export function stationPose({ slot, since }: Moon, now: number, reduced: boolean) {
  const angle = (STATIONS[slot % STATIONS.length] ?? 0) * (Math.PI / 180);
  const radius = slot < STATIONS.length ? 128 : 160;
  const bob = reduced ? 0 : 2 * Math.sin((now - since) / 900 + slot * GOLDEN_ANGLE);
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) + bob, z: 0, scale: 1 };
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
