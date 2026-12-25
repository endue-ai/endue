// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DeskToast } from "../elements/toast";
import { toast } from "./toast";

const stack = () => document.querySelector<HTMLElement>(".desk-toasts");
const shown = () => [...(stack()?.children ?? [])] as DeskToast[];
const said = () => shown().map((one) => one.dataset.said);
const action = (one: DeskToast | undefined) => one?.querySelector<HTMLElement>("[slot=action]");

beforeEach(() => {
  document.body.innerHTML = "<button id='from'>From</button>";
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it("says what went through for five seconds, and is gone from the page then", () => {
  toast("Copied", { tone: "success" });
  expect(stack()?.getAttribute("aria-live")).toBe("polite");
  expect(shown()).toHaveLength(1);
  expect(shown()[0]?.open).toBe(true);
  expect(shown()[0]?.textContent).toBe("Copied");
  // The stack says it, so it is not a status of its own as well.
  expect(shown()[0]?.hasAttribute("role")).toBe(false);
  vi.advanceTimersByTime(4999);
  expect(shown()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(shown()).toHaveLength(0);
});

it("leaves time to reach its button, which does the one thing and closes it", () => {
  const run = vi.fn();
  toast("3 notes archived", { tone: "success", action: { label: "Undo", run } });
  vi.advanceTimersByTime(7999);
  expect(action(shown()[0])?.textContent).toBe("Undo");
  document.getElementById("from")?.focus();
  action(shown()[0])?.focus();
  action(shown()[0])?.click();
  expect(run).toHaveBeenCalledOnce();
  expect(shown()).toHaveLength(0);
  expect(document.activeElement?.id).toBe("from");
});

it("a failure is an alert that stays until it is closed, with why on a second line", () => {
  const { close } = toast("The photo was not sent", { tone: "error", detail: "You are offline." });
  vi.advanceTimersByTime(600_000);
  expect(shown()[0]?.getAttribute("role")).toBe("alert");
  expect(shown()[0]?.querySelector("[slot=detail]")?.textContent).toBe("You are offline.");
  close();
  expect(shown()).toHaveLength(0);
});

it("what still runs stays, then says how it ended in the same place", () => {
  const work = toast("Writing the PDF…", { tone: "working" });
  vi.advanceTimersByTime(60_000);
  const [one] = shown();
  work.update("The PDF is in Downloads", { tone: "success" });
  expect(shown()).toEqual([one]);
  expect(one?.getAttribute("tone")).toBe("success");
  expect(one?.textContent).toBe("The PDF is in Downloads");
  vi.advanceTimersByTime(5000);
  expect(shown()).toHaveLength(0);
});

it("closed while it ran, it comes back only to say that it failed", () => {
  const work = toast("Writing the PDF…", { tone: "working" });
  work.close();
  work.update("The PDF is in Downloads", { tone: "success" });
  expect(shown()).toHaveLength(0);
  work.update("The PDF was not written", { tone: "error" });
  expect(said()).toEqual(["The PDF was not written"]);
  expect(shown()[0]?.open).toBe(true);
});

it("the same words said again are one toast that stays longer", () => {
  toast("Copied");
  vi.advanceTimersByTime(4000);
  toast("Copied");
  expect(said()).toEqual(["Copied"]);
  vi.advanceTimersByTime(4000);
  expect(said()).toEqual(["Copied"]);
  // Another tone is another thing said.
  toast("Copied", { tone: "error" });
  expect(shown()).toHaveLength(2);
});

it("holds three; the oldest gives way, and a failure last", () => {
  toast("One failed", { tone: "error" });
  for (const words of ["two", "three", "four"]) toast(words);
  expect(said()).toEqual(["One failed", "three", "four"]);
  for (const words of ["Two failed", "Three failed", "Four failed"])
    toast(words, { tone: "error" });
  expect(said()).toEqual(["Two failed", "Three failed", "Four failed"]);
});

it("long words and another language stay whole", () => {
  document.documentElement.lang = "ko";
  const words = "가".repeat(400);
  toast(words);
  expect(shown()[0]?.textContent).toBe(words);
  expect(shown()[0]?.shadowRoot?.querySelector("button")?.getAttribute("aria-label")).toBe("닫기");
  document.documentElement.lang = "";
});
