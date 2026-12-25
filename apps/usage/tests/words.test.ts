// @vitest-environment jsdom
// Lengths of time past a day read in days and hours, and the limit windows the core names in
// English are named in the desk's language, on the page and in its tips as in its words.
import { afterEach, expect, it, vi } from "vitest";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import type { Language } from "../../../packages/bridge/src/index";
import { createWords, englishName } from "../ui/words.js";
import { CODEX, limitsOf, NOW } from "./fixtures";
import { $, catalogs, mount } from "./harness";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

async function words(language: Language) {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) => catalogs[path.slice("messages/".length, -5) as Language],
  });
  await messages.ready;
  return createWords(messages);
}

it("a length from a day on is days and whole hours, under it hours and minutes", async () => {
  const en = await words("en");
  const short = (ms: number) => en.length(ms, true);
  expect(short(4 * MINUTE + 30_000)).toBe("4m 30s");
  expect(short(23 * HOUR + 59 * MINUTE)).toBe("23h 59m");
  // Exactly a day, and a minute past it: no hours or minutes left to say.
  expect(short(24 * HOUR)).toBe("1d");
  expect(short(24 * HOUR + MINUTE)).toBe("1d");
  expect(short(25 * HOUR + 30 * MINUTE)).toBe("1d 1h");
  expect(short(84 * HOUR + 8 * MINUTE)).toBe("3d 12h");
  expect(short(7 * 24 * HOUR)).toBe("7d");
  expect(en.length(84 * HOUR + 8 * MINUTE)).toBe("3 days 12 hours");

  const ko = await words("ko");
  expect(ko.length(84 * HOUR + 8 * MINUTE, true)).toBe("3일 12시간");
  expect(ko.length(2 * HOUR + 10 * MINUTE, true)).toBe("2시간 10분");
});

it("the core's English window names are said in the desk's language; a program's own stay", async () => {
  const ko = await words("ko");
  const name = (label: string, minutes?: number) => ko.window({ label, minutes });
  expect(name("5-hour limit", 300)).toBe("5시간 한도");
  expect(name("Weekly limit", 10_080)).toBe("주간 한도");
  expect(name("3-day limit", 4320)).toBe("3일 한도");
  expect(name("2-hour limit", 120)).toBe("2시간 한도");
  expect(name("90-minute limit", 90)).toBe("90분 한도");
  expect(name("Limit")).toBe("한도");
  expect(name("Spend limit")).toBe("지출 한도");
  // A name Codex gave, with the core's length in brackets.
  expect(name("Spark (Weekly limit)", 10_080)).toBe("Spark (주간 한도)");
  // The program's own wording, and a label that is not the English name of its length, stay.
  expect(name("Opus weekly", 10_080)).toBe("Opus weekly");
  expect(name("5-hour limit", 10_080)).toBe("5-hour limit");
  expect(name(" (Weekly limit)", 10_080)).toBe(" (Weekly limit)");

  // English says the core's own names back, and each length matches the core's (read.rs `named`).
  const en = await words("en");
  for (const minutes of [undefined, 1, 59, 60, 90, 300, 1440, 4320, 10_080, 43_200])
    expect(en.window({ label: englishName(minutes), minutes })).toBe(englishName(minutes));
  expect(englishName(10_080)).toBe("Weekly limit");
  expect(englishName(300)).toBe("5-hour limit");

  // A language with plural forms takes the one for the count.
  const fr = await words("fr");
  expect(fr.window({ label: "1-hour limit", minutes: 60 })).toBe("Limite sur 1 heure");
  expect(fr.window({ label: "3-day limit", minutes: 4320 })).toBe("Limite sur 3 jours");
});

it("in Korean a weekly window is 주간 한도 and its countdown days and hours, the tip its weekday", async () => {
  const reset = NOW + 84 * HOUR + 8 * MINUTE;
  const weekly = {
    ...{ id: "secondary", label: "Weekly limit", usedPercent: 6, windowMinutes: 10_080 },
    ...{ resetsAt: new Date(reset).toISOString(), asOf: new Date(NOW - 4 * MINUTE).toISOString() },
    ...{ source: "session" as const, stale: false },
  };
  await mount({ language: "ko", limits: [limitsOf(CODEX, "codex", [weekly])] });
  const gauge = $(`[data-key="gauge:${CODEX}:secondary"]`);
  expect(gauge.querySelector("h3")?.textContent).toBe("주간 한도");
  const left = $(`[data-key="left:${CODEX}:secondary"]`);
  expect(left.textContent).toBe("3일 12시간");
  // The reset is days away, so the tip names its day as well as its time.
  const when = new Intl.DateTimeFormat("ko", {
    ...{ weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  }).format(reset);
  expect(left.getAttribute("data-tip")).toMatch(new RegExp(`^${literal(when)}에 초기화\\. `));
  // The account's item in the sidebar: its share beside its name, the same in full as its tip.
  const item = $(`[data-key="pick:${CODEX}"]`);
  expect(item.querySelector(".desk-nav-meta")?.textContent).toBe("6%");
  expect(item.getAttribute("data-tip")).toBe("주간 한도 6% 사용, 3일 12시간 후 초기화");
});

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
