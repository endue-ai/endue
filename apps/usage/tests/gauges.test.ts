// @vitest-environment jsdom
// Each gauge from what the program stated, against values worked out by hand at the fixture clock.
import { afterEach, expect, it, vi } from "vitest";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { gaugeOf } from "../ui/pace.js";
import { createWords } from "../ui/words.js";
import {
  at,
  CLAUDE,
  CODEX,
  LIMITS,
  lasts,
  limitsOf,
  NOW,
  REACHED,
  reached,
  unknown,
} from "./fixtures";
import { $, $$, catalogs, mount } from "./harness";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;
const windowOf = (account: number, id: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: a vector's window.
  LIMITS[account].windows.find((one: any) => one.id === id);

async function words(language: "en" | "ko") {
  const messages = messagesFor({
    language,
    folder: "messages",
    load: async (path) => catalogs[path.slice("messages/".length, -5) as "en"],
  });
  await messages.ready;
  return createWords(messages);
}

it("percent, even-pace tick, burn rate and forecast equal the hand-computed values", async () => {
  // Claude Code's five hours: 23.5 now (09:58), 21.2 at 09:41, 18.4 at 09:20 (out of the half hour).
  // 2.3 points in 17 minutes is 8.12 an hour; 76.5 more takes 9.4 hours, past the reset at 12:00.
  const five = gaugeOf(windowOf(0, "five_hour"), NOW);
  expect(five.percent).toBe(23.5);
  expect(five.tick).toBeCloseTo(3 / 5, 6); // 07:00 to 12:00, three hours gone
  expect(five.burn).toBeCloseTo((2.3 / 17) * 60, 6);
  expect(five.left).toBe(2 * 60 * MINUTE);
  expect(five.forecast).toEqual({ state: "lasts" });
  expect(five).toMatchObject({ hollow: false, source: "reporter" });

  // Codex's five hours: one reading at 09:40, so no rate.
  const primary = gaugeOf(windowOf(1, "primary"), NOW);
  expect(primary.percent).toBe(14.5);
  expect(primary.tick).toBeCloseTo(100 / 300, 6); // 08:20 to 13:20, 100 minutes gone
  expect(primary.left).toBe(200 * MINUTE);
  expect(primary.burn).toBeUndefined();
  expect(primary.forecast).toEqual({ state: "unknown" });

  // A window without a reset time: its percent and source, nothing else.
  const weekly = gaugeOf(windowOf(1, "secondary"), NOW);
  expect(weekly).toMatchObject({
    percent: 4.5,
    tick: undefined,
    left: undefined,
    forecast: undefined,
  });

  // 72 at 16:20, 30 at 15:50: 84 an hour; 28 more takes 20 minutes, 16:40, 50 before 17:30.
  const fast = gaugeOf(reached, REACHED.now);
  expect(fast.burn).toBeCloseTo(84, 6);
  expect(fast.tick).toBeCloseTo(230 / 300, 6);
  expect(fast.forecast).toEqual({ state: "reached", at: at(16, 40) });

  // The page draws the same: the arc, the tick, the countdown and the rate.
  await mount();
  const ring = $(`[data-key="gauge:${CLAUDE}:five_hour"] .arc`);
  expect(ring.getAttribute("data-value")).toBe("23.5");
  expect($$(`[data-key="gauge:${CLAUDE}:five_hour"] .tick`)).toHaveLength(1);
  expect($$(`[data-key="gauge:${CODEX}:secondary"] .tick`)).toHaveLength(0);
  expect($(`[data-key="left:${CLAUDE}:five_hour"]`).textContent).toBe("2h");
  expect($(`[data-key="left:${CODEX}:primary"]`).textContent).toBe("3h 20m");
  expect($(`[data-key="burn:${CLAUDE}:five_hour"]`).textContent).toBe("8.1% an hour");
  expect($$(`[data-key="left:${CODEX}:secondary"]`)).toHaveLength(0);
});

it("the three forecast sentences", async () => {
  const sentences = {
    en: [
      "At this pace the limit is reached at 16:40, 50 minutes before it resets",
      "At this pace it lasts until the reset",
      "Not enough activity to tell",
    ],
    ko: [
      "이 속도면 16:40에 한도에 닿습니다. 초기화 50분 전입니다",
      "이 속도면 초기화 때까지 버팁니다",
      "판단할 만큼 사용 기록이 없습니다",
    ],
  };
  for (const language of ["en", "ko"] as const) {
    const say = await words(language);
    const told = [reached, lasts, unknown].map((window) =>
      say.forecast(gaugeOf(window, REACHED.now)),
    );
    expect(told, language).toEqual(sentences[language]);
  }

  // And on the page, beside each ring.
  await mount({
    now: REACHED.now,
    limits: [
      limitsOf(CLAUDE, "claude", [reached]),
      limitsOf(CODEX, "codex", [lasts, { ...unknown, id: "weekly" }]),
    ],
  });
  expect($$(".gauge .forecast").map((node) => node.textContent)).toEqual(sentences.en);
});

it("a stale window is hollow, a reset one says so, and no windows says the program records none", async () => {
  const aged = { ...windowOf(1, "primary"), stale: true, staleReason: "aged" };
  await mount({
    limits: [LIMITS[0], { ...limitsOf(CODEX, "codex", [aged]) }],
  });
  // Claude Code's weekly window passed its reset at 09:00: no percent, the reset sentence.
  const weekly = $(`[data-key="gauge:${CLAUDE}:seven_day"]`);
  expect(weekly.getAttribute("data-hollow")).toBe("");
  expect(weekly.getAttribute("aria-label")).toBe("Reset; waiting for the program's next report");
  expect(weekly.querySelector(".stale")?.textContent).toBe(
    "Reset; waiting for the program's next report",
  );
  expect(weekly.querySelector(".num")).toBeNull();
  expect(weekly.querySelector(".arc")?.getAttribute("data-value")).toBe("");
  expect(weekly.textContent).not.toMatch(/\b0%/);

  // Codex's, older than 15 minutes while the account worked since: hollow, with when it was stated.
  const old = $(`[data-key="gauge:${CODEX}:primary"]`);
  expect(old.getAttribute("data-hollow")).toBe("");
  expect(old.querySelector(".stale")?.textContent).toBe(
    `Last stated at ${new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse("2026-11-05T09:40:00Z"))}, and the account has worked since, so this may be behind`,
  );
  expect(old.querySelector(".num")?.textContent).toBe("14.5%");

  // A program that records no limits: the sentence, and no share beside the account's name.
  vi.useRealTimers();
  await mount({
    limits: [
      LIMITS[0],
      {
        ...limitsOf(CODEX, "codex", []),
        capability: { tokens: true, limits: false, account: false },
      },
    ],
  });
  const codex = $(`[data-account="${CODEX}"]`);
  expect(codex.querySelector(".gauge")).toBeNull();
  expect(codex.querySelector(".none")?.textContent).toBe(
    "This program does not record its limits here",
  );
  const row = $(`[data-key="pick:${CODEX}"]`);
  expect(row.querySelector(".desk-nav-meta")).toBeNull();
  expect(row.getAttribute("data-tip")).toBe("Tokens only; no limits recorded here");
});
