/** A forecast as MET Norway answers it: an entry an hour for sixty hours, then one every six. */
import type { NetFetchResult } from "@endue-ai/bridge";

export const HOUR = 3600_000;
const HOURLY = 60;
const DAYS = 9;

/** The temperature and the symbol of the hour that begins at a time. */
export type Hour = (ms: number) => { t: number; symbol?: string };

/** The compact forecast that begins with the hour `now` is in. */
export function metBody(now: number, of: Hour) {
  const start = Math.floor(now / HOUR) * HOUR;
  const times = Array.from({ length: HOURLY }, (_, i) => start + i * HOUR);
  const six = Math.ceil((start + HOURLY * HOUR) / (6 * HOUR)) * 6 * HOUR;
  for (let at = six; at < start + DAYS * 24 * HOUR; at += 6 * HOUR) times.push(at);
  const worst = (from: number, hours: number) => {
    const symbols = Array.from({ length: hours }, (_, i) => of(from + i * HOUR).symbol);
    return symbols.find((symbol) => symbol !== undefined) ?? "clearsky_day";
  };
  const timeseries = times.map((at, i) => ({
    time: new Date(at).toISOString().replace(".000", ""),
    data: {
      instant: { details: { air_temperature: of(at).t } },
      ...(i < HOURLY ? { next_1_hours: { summary: { symbol_code: worst(at, 1) } } } : {}),
      next_6_hours: { summary: { symbol_code: worst(at, 6) } },
    },
  }));
  return { type: "Feature", properties: { timeseries } };
}

export const answered = (json: unknown, headers: Record<string, string> = {}, status = 200) =>
  ({ status, headers, body: JSON.stringify(json), bodyEncoding: "utf8" }) as NetFetchResult;
