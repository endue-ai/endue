// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dateField, type MonthOptions, monthPicker, monthsOn, weekStartOf } from "./month";

const month = () => document.querySelector(".desk-month") as HTMLElement;
const title = () => month().querySelector(".desk-month-title")?.textContent;
const heads = () => [...month().querySelectorAll("th")].map((th) => th.textContent);
const day = (iso: string) => month().querySelector(`[data-day="${iso}"]`) as HTMLButtonElement;
const stop = () => month().querySelector<HTMLElement>('td [tabindex="0"]')?.dataset.day;
const key = (name: string, more: KeyboardEventInit = {}) =>
  month()
    .querySelector('td [tabindex="0"]')
    ?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...more }),
    );

function pick(options: Partial<MonthOptions> = {}, lang = "en") {
  document.documentElement.lang = lang;
  document.body.innerHTML = "<div></div>";
  const picked = vi.fn();
  const host = document.body.firstElementChild as HTMLElement;
  monthPicker(host, { value: "2026-12-24", pick: picked, ...options });
  return picked;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 3, 23, 30) });
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.lang = "";
});

describe("days and months", () => {
  it("a month later is the same day, or the last of a shorter month", () => {
    expect(monthsOn("2027-01-31", 1)).toBe("2027-02-28");
    expect(monthsOn("2028-01-31", 1)).toBe("2028-02-29");
    expect(monthsOn("2026-12-24", 1)).toBe("2027-01-24");
    expect(monthsOn("2026-01-15", -1)).toBe("2025-12-15");
    expect(monthsOn("2028-02-29", 12)).toBe("2029-02-28");
  });

  it("a week begins as the language has it", () => {
    expect(weekStartOf("en-US")).toBe(0);
    expect(weekStartOf("de-DE")).toBe(1);
    expect(weekStartOf("no such locale!")).toBe(1);
  });
});

describe("a month to pick from", () => {
  it("names the month and the days in the page's language", () => {
    pick({ weekStart: 1 }, "ko");
    expect(title()).toBe("2026년 12월");
    expect(heads()[0]).toBe("월");
    expect(day("2026-12-24").getAttribute("aria-label")).toBe("2026년 12월 24일 목요일");
    expect(month().querySelector(".desk-icon-btn")?.getAttribute("aria-label")).toBe("이전 달");
    pick({}, "de");
    expect(title()).toBe("Dezember 2026");
    // The day's own number, not "24." or "24일".
    expect(day("2026-12-24").textContent).toBe("24");
  });

  it("shows six whole weeks, with today, the day picked and the days around the month told apart", () => {
    pick({ weekStart: 0 });
    const days = [...month().querySelectorAll<HTMLElement>("td button")];
    expect(days).toHaveLength(42);
    expect(days[0]?.dataset.day).toBe("2026-11-29");
    expect(day("2026-11-30").hasAttribute("data-out")).toBe(true);
    expect(day("2026-12-24").getAttribute("aria-pressed")).toBe("true");
    // Half past eleven at night is still that day, whatever the time zone.
    expect(month().querySelector('[aria-current="date"]')).toBe(day("2026-12-03"));
    expect(stop()).toBe("2026-12-24");
    pick({ value: "" });
    expect(stop()).toBe("2026-12-03");
  });

  it("moves by days, weeks, months and years, from one tab stop", () => {
    pick({ weekStart: 1 });
    const moves: [string, KeyboardEventInit, string][] = [
      ["ArrowRight", {}, "2026-12-25"],
      ["ArrowDown", {}, "2027-01-01"],
      ["ArrowLeft", {}, "2026-12-31"],
      ["Home", {}, "2026-12-28"],
      ["End", {}, "2027-01-03"],
      ["ArrowUp", {}, "2026-12-27"],
      ["PageDown", {}, "2027-01-27"],
      ["PageUp", { shiftKey: true }, "2026-01-27"],
    ];
    for (const [name, more, at] of moves) {
      expect(key(name, more), name).toBe(false);
      expect(stop(), name).toBe(at);
      expect(document.activeElement).toBe(day(at));
    }
    expect(month().querySelectorAll('td [tabindex="0"]')).toHaveLength(1);
    expect(key("a")).toBe(true);
    expect(key("ArrowLeft", { metaKey: true })).toBe(true);
  });

  it("picks the day pressed, and none past its first and last", () => {
    const picked = pick({ min: "2026-12-10", max: "2026-12-26" });
    day("2026-12-25").click();
    expect(picked).toHaveBeenCalledWith("2026-12-25");
    expect(day("2026-12-25").getAttribute("aria-pressed")).toBe("true");
    expect(day("2026-12-27").disabled).toBe(true);
    key("ArrowDown");
    expect(stop()).toBe("2026-12-26");
    key("PageUp");
    expect(stop()).toBe("2026-12-10");
    // A day kept from before the limits are set is no place to stand.
    pick({ value: "2020-01-01", min: "2026-12-10" });
    expect(stop()).toBe("2026-12-10");
  });

  it("goes to the months beside it with its two buttons", () => {
    pick();
    const [back, on] = month().querySelectorAll<HTMLElement>(".desk-month-head button");
    on?.click();
    expect(title()).toBe("January 2027");
    back?.click();
    back?.click();
    expect(title()).toBe("November 2026");
  });
});

describe("a date field", () => {
  const input = () => document.querySelector("input") as HTMLInputElement;
  const button = () => document.querySelector(".desk-date > button") as HTMLButtonElement;
  const panel = () => document.querySelector(".desk-popover") as HTMLElement;

  beforeEach(() => {
    document.documentElement.lang = "en";
    document.body.innerHTML = `<label>Due <input type="date" class="desk-field" value="2026-12-24" /></label>`;
  });

  it("opens a month at its day, and has the day picked in it", () => {
    dateField(input());
    const changed = vi.fn();
    input().addEventListener("change", changed);
    expect(button().getAttribute("aria-label")).toBe("Pick a date");
    button().click();
    expect(panel().hidden).toBe(false);
    expect(document.activeElement).toBe(day("2026-12-24"));
    day("2026-12-31").click();
    expect(input().value).toBe("2026-12-31");
    expect(changed).toHaveBeenCalledOnce();
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
    // The same day again is no change.
    button().click();
    day("2026-12-31").click();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("names its button in the page's language, which may change", async () => {
    dateField(input());
    document.documentElement.lang = "ko";
    await Promise.resolve();
    expect(button().getAttribute("aria-label")).toBe("날짜 고르기");
    expect(panel().getAttribute("aria-label")).toBe("날짜 고르기");
  });

  it("keeps the engine's own month closed, and cannot be opened while the field cannot be written in", async () => {
    dateField(input());
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    expect(input().dispatchEvent(click)).toBe(false);
    input().disabled = true;
    await Promise.resolve();
    expect(button().disabled).toBe(true);
    input().disabled = false;
    await Promise.resolve();
    expect(button().disabled).toBe(false);
  });
});
