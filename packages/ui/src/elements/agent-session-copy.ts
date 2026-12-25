import * as catalogs from "./agent-session/catalogs";

const messages: Record<string, typeof catalogs.en> = catalogs;
export const sessionCopy = (lang = "en") => messages[lang.split("-")[0] ?? "en"] ?? catalogs.en;
export type SessionCopy = typeof catalogs.en;
export function recent(value: string | undefined, lang: string, now: number): string {
  if (!value) return "";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "";
  const minutes = Math.max(0, Math.floor((now - time) / 60000));
  const fmt = new Intl.RelativeTimeFormat(lang, { style: "short" });
  return minutes === 0
    ? sessionCopy(lang).now
    : minutes < 60
      ? fmt.format(-minutes, "minute")
      : minutes < 1440
        ? fmt.format(-Math.floor(minutes / 60), "hour")
        : fmt.format(-Math.floor(minutes / 1440), "day");
}
