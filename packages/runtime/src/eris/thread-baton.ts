/**
 * The baton between agents on Eris's threads (JN-03, ADR 0766): when work moves from one agent to
 * the next (ADR 0762), its baton passes through her. A chip rides back into her on the first
 * agent's thread as that thread runs back, stays with her while the person's yes is awaited
 * (`desk.eris.baton-hold`), then rides out on the next agent's thread once no other baton is still
 * on its way in, and stays a moment near its end, where the thread's line then stands (`CHIP_AT`). It says who the baton comes from, how many files
 * they changed and how many lines the person added. With reduced motion nothing rides: the chip
 * shows near the next agent's end. The canvas (`thread-canvas.ts`) places it with `chipBox`.
 */
import type { DeskState } from "../shell/state";
import { clipped, GIST_MAX } from "./agent-steps";
import { erisText } from "./copy";
import type { Helper } from "./delegation-tasks";
import { BODY_GAP, CHIP_AT, spanOf, type Way } from "./thread-draw";
import { lengthOf } from "./thread-way";
import type { ErisThread } from "./threads";

/** How long the baton takes to ride out to the next agent, and how long it then stays there. */
export const RELAY_MS = 1200;
export const STAY_MS = 2400;
/** Where a baton stays with her: this many of her body's gaps out along the thread. */
const HELD_GAPS = 1.6;
/** The fewest characters the chip gives the names of the agents it comes from. */
const FROM_MIN = 6;

type Baton = NonNullable<ErisThread["baton"]>;
const ride = (t: number) => 1 - (1 - t) ** 3;

/** One agent's part of a baton as the next agent reads it (`batonText`). */
interface Leg {
  name: string;
  task: string;
  files: number;
}

const FROM = /^From (.+?) \(task ([^)\s]+)\)/;
const FILES = "- Files it changed: ";

/** The agents' parts of baton `text`: who, from which task, how many files they changed. */
export function legsOf(text: string): Leg[] {
  return text.split("\n\n").flatMap((part) => {
    const [head = "", ...lines] = part.split("\n");
    const from = FROM.exec(head);
    if (!from?.[1] || !from[2]) return [];
    const files = lines.find((l) => l.startsWith(FILES))?.slice(FILES.length);
    return [{ name: from[1], task: from[2], files: files ? files.split(", ").length : 0 }];
  });
}

const waits = (h: Helper) => h.state === "queued" || h.state === "running";

/**
 * What the baton on `thread` says: who it comes from, how many files they changed, and, once it
 * is with her, how many lines the person added. A thread running back carries its own part.
 */
export function batonLabel(
  s: Pick<DeskState, "lang" | "helpers">,
  thread: Pick<ErisThread, "name" | "helpers" | "baton">,
): string | undefined {
  if (!thread.baton) return undefined;
  const ids = new Set(thread.helpers ?? []);
  const back = thread.baton === "back";
  const mine = (h: Helper) =>
    back ? legsOf(h.baton ?? "").some((l) => ids.has(l.task)) : ids.has(h.id);
  const taker = s.helpers.findLast((h) => waits(h) && !!h.baton && mine(h));
  const legs = legsOf(taker?.baton ?? "").filter((l) => !back || ids.has(l.task));
  const names = back ? [thread.name] : [...new Set(legs.map((l) => l.name))];
  const files = legs.reduce((n, l) => n + l.files, 0);
  const added = back ? 0 : (taker?.added?.length ?? 0);
  const tail = [
    ...(files ? [erisText(s.lang, "baton.files", { count: files })] : []),
    ...(added ? [erisText(s.lang, "baton.added", { count: added })] : []),
  ]
    .map((part) => ` · ${part}`)
    .join("");
  const head = (from: string) => erisText(s.lang, "baton.chip", { from });
  // The names give way first, so the counts still show in the line's 40 characters.
  const room = Math.max(FROM_MIN, GIST_MAX - [...head("")].length - [...tail].length);
  return clipped(head(clipped(names.join(", ") || thread.name, room)) + tail);
}

/** Where a baton's chip is along its way (0 at her, 1 at the end), and whether it still moves. */
export interface BatonSpot {
  t: number;
  moves: boolean;
}

/** A way whose thread may carry a baton. */
export type BatonWay = Way & { thread: Way["thread"] & Pick<ErisThread, "baton"> };

/**
 * Where the baton on `way` is at `now`, as it has been since `since`; none once it has gone. One
 * going out waits with her while another still runs back into her (`backing`).
 */
export function batonAt(
  way: BatonWay,
  since: number,
  now: number,
  reduced: boolean,
  backing: boolean,
): BatonSpot | undefined {
  const { baton } = way.thread;
  const length = lengthOf(way.from, way.to, way.bend);
  if (!baton || length <= BODY_GAP) return undefined;
  const held = Math.min(0.5, (BODY_GAP * HELD_GAPS) / length);
  if (baton === "held") return { t: held, moves: false };
  if (baton === "back") {
    // It rides the thread's tip as the thread runs back, from where a line stands, and goes into
    // her with it.
    const [, tip] = spanOf(way, now, reduced);
    return !reduced && tip > held ? { t: Math.min(CHIP_AT, tip), moves: true } : undefined;
  }
  const gone = now - since >= (reduced ? 0 : RELAY_MS) + STAY_MS;
  if (gone) return undefined;
  if (reduced) return { t: CHIP_AT, moves: false };
  if (backing) return { t: held, moves: true };
  const p = Math.min(1, (now - since) / RELAY_MS);
  const [, grown] = spanOf(way, now, false);
  const t = held + (CHIP_AT - held) * ride(p);
  return { t: Math.max(held, Math.min(grown, t)), moves: true };
}

/**
 * The batons on the ways drawn, one chip a thread: when each came as it is now, kept from frame to
 * frame. One going out counts from when no other is still on its way in.
 */
export class Relays {
  readonly #came = new Map<string, { baton: Baton; since: number }>();

  spots<W extends BatonWay>(ways: readonly W[], now: number, reduced: boolean) {
    const backing = ways.some(
      (w) => w.thread.baton === "back" && batonAt(w, w.thread.since, now, reduced, false),
    );
    const placed: { way: W; spot: BatonSpot }[] = [];
    const seen = new Set<string>();
    for (const way of ways) {
      const { id, baton } = way.thread;
      if (!baton || seen.has(id)) continue;
      seen.add(id);
      const was = this.#came.get(id);
      const anew = !was || was.baton !== baton || (baton === "out" && backing);
      const since = baton === "back" ? way.thread.since : anew || !was ? now : was.since;
      this.#came.set(id, { baton, since });
      const spot = batonAt(way, since, now, reduced, backing);
      if (spot) placed.push({ way, spot });
    }
    for (const id of this.#came.keys()) if (!seen.has(id)) this.#came.delete(id);
    return placed;
  }
}
