/**
 * The forecasts the desk has asked for (ADR 1002), each kept until it expires (`weather.ts`): the one for
 * where the person is with the briefing's own things, so that it outlasts a restart, and the last few for
 * other places while the desk runs.
 */
import type { Place } from "./settings";
import { fetchForecast, type Kept, type NetFetch, placeKey } from "./weather";

/** How many other places' forecasts are kept. */
const MOST = 12;

export interface ForecastsDeps {
  fetch: NetFetch;
  /** Whether the network may be asked (the person's grant); asked only when needed. */
  net(): Promise<boolean>;
  now(): number;
  /** The one that is kept for where the person is. */
  here: { get(): Kept | undefined; set(kept: Kept): void };
}

/** The forecast for `place`, `here` where that is where the person is; undefined when none comes. */
export type Forecasts = (place: Place, here?: boolean) => Promise<unknown>;

export function forecastsOf(deps: ForecastsDeps): Forecasts {
  const others = new Map<string, Kept>();
  return async (place, here = false) => {
    if (!(await deps.net())) return undefined;
    const key = placeKey(place);
    const own = deps.here.get();
    const had = own?.key === key ? own : others.get(key);
    try {
      const { body, kept } = await fetchForecast(deps.fetch, place, had, deps.now());
      if (here) {
        if (kept !== own) deps.here.set(kept);
      } else if (kept !== had) {
        others.delete(key);
        others.set(key, kept);
        const oldest = others.keys().next();
        if (others.size > MOST && !oldest.done) others.delete(oldest.value);
      }
      return body;
    } catch {
      return undefined;
    }
  };
}
