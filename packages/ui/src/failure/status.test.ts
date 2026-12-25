// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { showStatus } from "./status";

let line: HTMLElement;
beforeEach(() => {
  document.documentElement.lang = "en";
  document.body.innerHTML = '<div class="desk-status-line" role="status"></div>';
  line = document.body.firstElementChild as HTMLElement;
});

const failure = { title: "a.md was not saved", error: "write ENOSPC: no space left on device" };
const title = () => line.querySelector(".desk-error-title")?.textContent;

describe("an app's status line", () => {
  it("says a sentence, and nothing when there is none", () => {
    showStatus(line, "Saved a.md");
    const text = line.firstChild;
    expect(line.textContent).toBe("Saved a.md");
    showStatus(line, "Saved a.md");
    expect(line.firstChild).toBe(text);
    for (const none of ["", null, undefined]) {
      showStatus(line, "Saved a.md");
      showStatus(line, none);
      expect(line.childNodes).toHaveLength(0);
    }
    const link = document.createElement("a");
    showStatus(line, link);
    expect(line.firstChild).toBe(link);
    showStatus(line, "Signed in to endue ID");
    expect(line.querySelector("[data-product]")).not.toBeNull();
  });

  it("holds a failure as one text with its Details, which alone is read out", () => {
    showStatus(line, "Saving a.md…");
    showStatus(line, failure);
    const panel = line.firstElementChild;
    expect(panel?.className).toBe("desk-error-panel is-compact");
    expect(panel?.getAttribute("role")).toBe("alert");
    expect(line.getAttribute("aria-live")).toBe("off");
    expect(title()).toBe("a.md was not saved. The disk is full. Free some space, then try again.");
    showStatus(line, { ...failure });
    expect(line.firstElementChild).toBe(panel);
    showStatus(line, "Saved a.md");
    expect(line.textContent).toBe("Saved a.md");
    expect(line.hasAttribute("aria-live")).toBe(false);
  });

  it("puts a failure away when it is closed, and says it again when it comes back", () => {
    showStatus(line, failure);
    const close = line.querySelector<HTMLButtonElement>(".desk-error-close");
    expect(close?.getAttribute("aria-label")).toBe("Close");
    close?.click();
    expect(line.childNodes).toHaveLength(0);
    showStatus(line, failure);
    expect(title()).toMatch(/^a\.md was not saved\./);
  });

  it("a page's own way to put it away wins", () => {
    let closed = 0;
    showStatus(line, { ...failure, dismiss: () => (closed += 1) });
    line.querySelector<HTMLButtonElement>(".desk-error-close")?.click();
    expect(closed).toBe(1);
  });
});
