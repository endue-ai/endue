// @vitest-environment jsdom
// What takes something away is pressed on purpose (C-02): a danger confirmation starts on Cancel,
// one that does not starts on its action; a page the studio does not have says so and leads back
// to the dashboard (DV-24).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOverlay } from "../ui/overlay.js";
import { PAGES } from "../ui/pages.js";
import { say, useEnglish } from "./words";

useEnglish();

afterEach(() => document.body.replaceChildren());

const settle = () => new Promise((r) => setTimeout(r, 0));
const label = (el: Element | null) => el?.textContent?.trim();

describe("a confirmation", () => {
  it("that removes something starts on Cancel", async () => {
    const overlay = createOverlay(document);
    const answer = overlay.confirm({
      title: "Remove",
      text: "Remove web?",
      ok: "Remove",
      danger: true,
    });
    await settle();
    expect(label(document.activeElement)).toBe(say("common.cancel"));
    (document.activeElement as HTMLButtonElement).click();
    await expect(answer).resolves.toBe(false);
  });

  it("that removes nothing starts on its action", async () => {
    const overlay = createOverlay(document);
    const answer = overlay.confirm({ title: "Start", text: "Start web?", ok: "Start" });
    await settle();
    expect(label(document.activeElement)).toBe("Start");
    (document.activeElement as HTMLButtonElement).click();
    await expect(answer).resolves.toBe(true);
  });
});

describe("a page the studio does not have", () => {
  it("says it is not here and leads to the dashboard", () => {
    const go = vi.fn();
    const page = PAGES.missing?.({ go });
    const text = page.element.textContent;
    expect(text).toContain(say("shell.notFound"));
    expect(text).toContain(say("shell.notFoundText"));
    expect(text).not.toContain("on its way");
    page.element.querySelector("button")?.click();
    expect(go).toHaveBeenCalledExactlyOnceWith("dashboard");
  });
});
