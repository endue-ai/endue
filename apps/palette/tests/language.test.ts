// @vitest-environment jsdom
// The palette speaks the desk's language and follows a change of it while open: the title, the
// hints, the sections and the rows are worded again, and what was typed stays.
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "./harness";
import { sayIn } from "./say";

afterEach(() => vi.useRealTimers());

const text = (selector: string) => document.querySelector(selector)?.textContent;

describe("the palette's language", () => {
  it("opens in the desk's language: title, hints, example and sections", async () => {
    const palette = await mount({ language: "ko" });
    const ko = sayIn("ko");
    expect(text('[data-testid="title"]')).toBe(ko("search.title"));
    expect(palette.input.placeholder).toBe(ko("search.example"));
    expect(text('[data-testid="hints"]')).toContain(ko("hint.run"));
    expect(document.title).not.toBe("");
    expect(palette.sections().map(([title]) => title)).toEqual([ko("section.commands")]);
  });

  it("is worded again when the language changes, keeping what was typed", async () => {
    const palette = await mount({ language: "fr" });
    palette.type("zzz");
    expect(palette.list.querySelector(".desk-finder-none")?.textContent).toBe(
      sayIn("fr")("searching"),
    );
    palette.speak("de");
    const de = sayIn("de");
    expect(palette.input.value).toBe("zzz");
    expect(text('[data-testid="title"]')).toBe(de("search.title"));
    expect(palette.input.placeholder).toBe(de("search.example"));
    expect(text('[data-testid="hints"]')).toContain(de("hint.close"));
    expect(palette.input.getAttribute("aria-label")).toBe(de("search.label"));
    expect(palette.list.querySelector(".desk-finder-none")?.textContent).toBe(de("searching"));
  });

  it("words a hit's kind in the language of the moment", async () => {
    const palette = await mount({ language: "ja" });
    palette.type("term");
    await vi.advanceTimersByTimeAsync(130);
    palette.apps.resolve({
      hits: [{ id: "app:endue.terminal", kind: "app", title: "Terminal", app: "endue.terminal" }],
    });
    await vi.advanceTimersByTimeAsync(1);
    const detail = () => palette.list.querySelector(".desk-finder-note")?.textContent;
    expect(detail()).toBe(sayIn("ja")("hit.app", { detail: "endue.terminal" }));
    palette.speak("zh");
    expect(detail()).toBe(sayIn("zh")("hit.app", { detail: "endue.terminal" }));
  });
});
