// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectModel } from "../ui/connect.js";
import { createConnectView } from "../ui/connect-view.js";
import { sayIn } from "./say";

// The ways in on the page (ADR 1009): a card for each way, the Mac's Calendar first and
// Recommended, one filled button in all, and what went wrong with a connect under them.

const model = (more: Partial<ConnectModel> = {}): ConnectModel => ({
  mac: "connect",
  busy: false,
  failure: null,
  ...more,
});

function page(language: "en" | "ko" = "en") {
  const on = { connect: vi.fn(), pick: vi.fn(), make: vi.fn() };
  const view = createConnectView(document, on, sayIn(language));
  document.body.append(view.root);
  const ways = () => [...view.root.querySelectorAll<HTMLElement>("[data-way]")];
  const button = (way: string) =>
    view.root.querySelector<HTMLButtonElement>(`[data-way="${way}"] button`);
  const filled = () => [...view.root.querySelectorAll(".desk-btn-primary")];
  return { view, on, ways, button, filled };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("the ways in on the page", () => {
  it("are three cards, the Mac's Calendar first and Recommended, with one filled button", () => {
    const p = page();
    p.view.show(model());
    expect(p.view.root.querySelector("h2")?.textContent).toBe("Connect a calendar to see it here");
    expect(p.ways().map((w) => w.dataset.way)).toEqual(["mac", "file", "new"]);
    expect(p.ways().map((w) => w.querySelector("strong")?.firstChild?.textContent)).toEqual([
      "Calendar on this Mac",
      "Open an .ics file",
      "Start a new calendar",
    ]);
    expect(p.ways()[0]?.hasAttribute("data-recommended")).toBe(true);
    expect(p.ways()[0]?.querySelector(".desk-badge")?.textContent).toBe("Recommended");
    expect(p.view.root.querySelectorAll(".desk-badge")).toHaveLength(1);
    expect(p.filled()).toEqual([p.button("mac")]);
    expect([p.button("mac"), p.button("file"), p.button("new")].map((b) => b?.textContent)).toEqual(
      ["Connect", "Choose a file", "Create"],
    );
    // Every button is a button of the kit, and none submits a form.
    for (const b of view(p).buttons) {
      expect(b.classList.contains("desk-btn")).toBe(true);
      expect(b.type).toBe("button");
    }
    // The title names the section.
    expect(p.view.root.getAttribute("aria-labelledby")).toBe(p.view.root.querySelector("h2")?.id);
  });

  it("each button does its own thing, once a press", () => {
    const p = page();
    p.view.show(model());
    p.button("mac")?.click();
    p.button("file")?.click();
    p.button("new")?.click();
    p.button("new")?.click();
    expect(p.on.connect).toHaveBeenCalledTimes(1);
    expect(p.on.pick).toHaveBeenCalledTimes(1);
    expect(p.on.make).toHaveBeenCalledTimes(2);
  });

  it("while it connects the button says so, and is marked busy", () => {
    const p = page();
    p.view.show(model({ busy: true }));
    expect(p.button("mac")?.textContent).toBe("Connecting…");
    expect(p.button("mac")?.getAttribute("aria-busy")).toBe("true");
    p.view.show(model());
    expect(p.button("mac")?.hasAttribute("aria-busy")).toBe(false);
  });

  it("connected with nothing to show: the card says so, and a new calendar is the way in front", () => {
    const p = page();
    p.view.show(model({ mac: "connected" }));
    expect(p.ways().map((w) => w.dataset.way)).toEqual(["mac", "file", "new"]);
    expect(p.button("mac")).toBeNull();
    expect(p.ways()[0]?.textContent).toContain("The Mac's Calendar has no events to show yet.");
    expect(p.ways()[0]?.hasAttribute("data-recommended")).toBe(false);
    expect(p.filled()).toEqual([p.button("new")]);
  });

  it("with no Mac's Calendar on this computer there are two, a new calendar in front", () => {
    const p = page();
    p.view.show(model({ mac: "absent" }));
    expect(p.ways().map((w) => w.dataset.way)).toEqual(["file", "new"]);
    expect(p.filled()).toEqual([p.button("new")]);
    expect(p.view.root.querySelector(".desk-badge")).toBeNull();
  });

  it("says what went wrong under the cards, and no longer once it is over", () => {
    const p = page();
    p.view.show(
      model({ failure: { text: "macOS has not let endue read the Calendar.", tone: "attention" } }),
    );
    const panel = p.view.root.lastElementChild;
    expect(panel?.textContent).toContain("macOS has not let endue read the Calendar");
    expect(panel?.matches("[data-way]")).toBe(false);
    p.view.show(model());
    expect(p.view.root.textContent).not.toContain("macOS has not let");
  });

  it("the button that had the focus keeps it across a draw", () => {
    const p = page();
    p.view.show(model());
    p.button("file")?.focus();
    p.view.show(model({ busy: true }));
    expect(document.activeElement).toBe(p.button("file"));
    // The focus was elsewhere: a draw does not take it.
    (document.activeElement as HTMLElement).blur();
    p.view.show(model());
    expect(p.view.root.contains(document.activeElement)).toBe(false);
  });

  it("is drawn once however often it is shown", () => {
    const p = page();
    for (let i = 0; i < 4; i++) p.view.show(model());
    expect(p.view.root.querySelectorAll("h2")).toHaveLength(1);
    expect(p.ways()).toHaveLength(3);
    expect(document.querySelectorAll(".cal-connect")).toHaveLength(1);
  });

  it("speaks Korean, with every word from the catalog", () => {
    const p = page("ko");
    p.view.show(model());
    expect(p.view.root.querySelector("h2")?.textContent).toBe("캘린더를 연결하면 여기서 바로 봐요");
    expect(p.ways().map((w) => w.querySelector("strong")?.firstChild?.textContent)).toEqual([
      "Mac 캘린더 그대로",
      ".ics 파일 열기",
      "새 캘린더 만들기",
    ]);
    expect(p.button("mac")?.textContent).toBe("연결");
    expect(p.view.root.textContent).not.toMatch(/connect\./);
  });
});

/** The buttons a page drew. */
function view(p: ReturnType<typeof page>) {
  return { buttons: [...p.view.root.querySelectorAll("button")] };
}
