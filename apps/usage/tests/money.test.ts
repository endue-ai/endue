// @vitest-environment jsdom
// Money is off until the person turns it on; then every token total has its estimate at API prices,
// labelled with the table's date, and a model the table lacks shows tokens alone.
import { afterEach, expect, it, vi } from "vitest";
import { costOf, micro, tableOf } from "../ui/money.js";
import { $, $$, mount } from "./harness";

afterEach(() => vi.useRealTimers());

/** A table for the tests: two of the vectors' four models, in dollars per million tokens. */
const SHIPPED = {
  date: "2026-12-01",
  currency: "USD",
  models: {
    "claude-opus-5-5": { input: "15", output: "75", cacheRead: "1.5", cacheWrite: "18.75" },
    "gpt-5.5": { input: "1.25", output: "10", cacheRead: "0.125", cacheWrite: "0" },
  },
};
const PERSON = {
  date: "2026-12-05",
  currency: "USD",
  models: { "claude-opus-5-5": { input: "30", output: "150", cacheRead: "3", cacheWrite: "37.5" } },
};

it("money is off until asked, then every price says estimate and the table's date", async () => {
  // Exact sums: the vectors' Opus rows are 55 in, 730 out, 8,800 cache read, 900 cache write.
  expect(micro("1.5")).toBe(1_500_000n);
  expect(micro("x")).toBeUndefined();
  const opus = {
    model: "claude-opus-5-5",
    input: 55,
    output: 730,
    cacheRead: 8800,
    cacheWrite: 900,
  };
  // 55×15 + 730×75 + 8800×1.5 + 900×18.75 = 825 + 54750 + 13200 + 16875 = 85650 per million.
  expect(costOf([opus], SHIPPED)).toBe(85_650n * 1_000_000n);
  expect(costOf([{ ...opus, model: "claude-sonnet-5-5" }], SHIPPED)).toBeUndefined();
  expect(tableOf(SHIPPED, {})).toBe(SHIPPED);
  expect(tableOf(SHIPPED, PERSON)).toBe(PERSON);

  // Off: no price or currency sign anywhere.
  await mount({ prices: SHIPPED });
  expect($$(".price")).toHaveLength(0);
  expect(document.body.textContent).not.toMatch(/[$€£¥]|≈/);

  // On: by model, Opus and GPT-5.5 have a price; Sonnet and the Codex model do not.
  vi.useRealTimers();
  await mount({ prices: SHIPPED, settings: { "endue.usage.money": true } });
  $('[data-group="model"]').click();
  await Promise.resolve();
  const bar = (key: string) => $(`#bars [data-bar="${key}"]`);
  expect(bar("claude-opus-5-5").querySelector(".price")?.textContent).toBe("≈ $0.09");
  expect(bar("gpt-5.5").querySelector(".price")).not.toBeNull();
  expect(bar("claude-sonnet-5-5").querySelector(".price")).toBeNull();
  expect(bar("gpt-5.5-codex").querySelector(".price")).toBeNull();
  // The total mixes models without a price: tokens alone.
  expect(document.querySelector("#total .price")).toBeNull();
  for (const price of $$(".price"))
    expect(price.getAttribute("data-tip")).toBe("Estimate at API prices of 2026-12-01");
  // The table's sessions too, under an Estimate column.
  expect($$("#sessions th").map((th) => th.textContent)).toContain("Estimate");

  // The person's table wins over the one Usage ships.
  vi.useRealTimers();
  await mount({
    prices: SHIPPED,
    settings: { "endue.usage.money": true, "endue.usage.prices": PERSON },
  });
  $('[data-group="model"]').click();
  await Promise.resolve();
  expect(bar("claude-opus-5-5").querySelector(".price")?.textContent).toBe("≈ $0.17");
  expect(bar("gpt-5.5").querySelector(".price")).toBeNull();
  for (const price of $$(".price"))
    expect(price.getAttribute("data-tip")).toBe("Estimate at API prices of 2026-12-05");
});
