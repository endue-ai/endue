// @vitest-environment jsdom
// The person's menu while the desk's edges keep five places (issue 1791, ADR 0841), which they do
// by default (issue 1808): the bell and the profile chip stepped aside, so the menu holds
// Notifications, with how many are unread, and the profile as a row that opens the profile menu.
// With one place each it is as before.
import { afterEach, describe, expect, it, vi } from "vitest";
import { setup } from "./account-fixtures";

afterEach(() => document.body.replaceChildren());

describe("the person's menu on the desk's edges (ADR 0841)", () => {
  it("with eris the menu holds Notifications with how many are unread, and Profile opens the profile menu (issue 1791)", async () => {
    const { commands, store, popover, profile, row, open, unmount } = setup("Mira", {
      edges: "eris",
      unread: 3,
    });
    const ran: string[] = [];
    commands.set("desk.notify.history", () => void ran.push("history"));
    store.set({ modeId: "base" });
    // The avatar's name says the notices too, since the bell stepped aside.
    expect(profile()?.getAttribute("aria-label")).toBe(
      "User information · Inbox · 2 · Notifications · 3",
    );
    store.set({ attention: [] });
    expect(profile()?.dataset.attention).toBe("3");
    expect(profile()?.getAttribute("aria-label")).toBe("User information · Notifications · 3");
    await open();
    const rows = [...(popover()?.querySelectorAll<HTMLElement>('[role="menu"] > *') ?? [])];
    expect(rows.map((r) => r.dataset.key)).toEqual([
      "account-inbox",
      "account-notifications",
      "account-brain",
      "account-profile-menu",
      "account-settings",
    ]);
    expect(row("account-notifications")?.textContent).toBe("Notifications3");
    expect(row("account-notifications")?.getAttribute("aria-label")).toBe("Notifications · 3");
    expect(row("account-profile-menu")?.textContent).toBe("ProfileBase");
    expect(row("account-profile-menu")?.getAttribute("aria-label")).toBe("Profile · Base");
    // The profile is a row of the menu now, not a line under it.
    const lines = [...(popover()?.querySelectorAll(":scope > .pop-row") ?? [])];
    expect(lines.map((l) => l.textContent)).not.toContain("ProfileBase");

    row("account-notifications")?.click();
    await vi.waitFor(() => expect(ran).toEqual(["history"]));
    expect(store.get().popover).toBeNull();
    await commands.get("desk.account.open")?.();
    row("account-profile-menu")?.click();
    expect(store.get().popover).toBe("mode-menu");
    unmount();
  });

  it("with eris the counts hold at their edges, in Korean too, and follow the setting (issue 1791)", async () => {
    const desk = { edges: "eris", unread: 0 };
    const { store, profile, row, open, unmount, told } = setup("Mira", desk);
    store.set({ attention: [], modeId: "base" });
    // Nothing unread: no dot, no count beside the row, and its name still says the number.
    expect(profile()?.dataset.attention).toBeUndefined();
    expect(profile()?.getAttribute("aria-label")).toBe("User information");
    await open();
    expect(row("account-notifications")?.textContent).toBe("Notifications");
    expect(row("account-notifications")?.getAttribute("aria-label")).toBe("Notifications · 0");
    // Notices arrive while the menu is open: the row counts them at once, 99+ past 99.
    desk.unread = 120;
    told.notices();
    expect(row("account-notifications")?.textContent).toBe("Notifications99+");
    expect(row("account-notifications")?.getAttribute("aria-label")).toBe("Notifications · 120");
    expect(profile()?.dataset.attention).toBe("120");
    // A profile in force that the desk does not hold has no name to show.
    store.set({ modeId: "gone" });
    expect(row("account-profile-menu")?.textContent).toBe("Profile");
    expect(row("account-profile-menu")?.getAttribute("aria-label")).toBe("Profile");
    // Korean on screen.
    store.set({ lang: "ko" });
    expect(row("account-notifications")?.getAttribute("aria-label")).toBe("알림 · 120");
    expect(row("account-profile-menu")?.textContent).toBe("프로필");
    // The person goes back to one place each: the rows and the avatar's count go at once.
    desk.edges = "one";
    told.settings(["desk.shell.edges"]);
    expect(row("account-notifications")).toBeNull();
    expect(row("account-profile-menu")).toBeNull();
    expect(profile()?.dataset.attention).toBeUndefined();
    // A notice told after that draws nothing new.
    desk.unread = 121;
    told.notices();
    expect(profile()?.dataset.attention).toBeUndefined();
    unmount();
  });

  it("with no settings at all the menu is the default's, and the keys walk its rows (issue 1808)", async () => {
    const { store, popover, profile, row, open, unmount } = setup();
    store.set({ modeId: "base" });
    // No notices to count: the avatar says the inbox alone.
    expect(profile()?.getAttribute("aria-label")).toBe("User information · Inbox · 2");
    await open();
    const rows = [...(popover()?.querySelectorAll<HTMLElement>('[role="menu"] > *') ?? [])];
    expect(rows.map((r) => r.dataset.key)).toEqual([
      "account-inbox",
      "account-notifications",
      "account-brain",
      "account-profile-menu",
      "account-settings",
    ]);
    expect(row("account-notifications")?.textContent).toBe("Notifications");
    const focused = () => (document.activeElement as HTMLElement | null)?.dataset.key;
    const down = () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
      );
      return focused();
    };
    expect(focused()).toBe("account-inbox");
    expect([down(), down(), down(), down()]).toEqual([
      "account-notifications",
      "account-brain",
      "account-profile-menu",
      "account-settings",
    ]);
    unmount();
  });

  it("with each thing in one place the menu has neither, and the profile is a line (issue 1791)", async () => {
    const { store, popover, profile, row, open, unmount } = setup("Mira", {
      edges: "one",
      unread: 3,
    });
    store.set({ modeId: "base" });
    expect(profile()?.getAttribute("aria-label")).toBe("User information · Inbox · 2");
    await open();
    expect(row("account-notifications")).toBeNull();
    expect(row("account-profile-menu")).toBeNull();
    const lines = [...(popover()?.querySelectorAll(":scope > .pop-row") ?? [])];
    expect(lines.map((l) => l.textContent)).toContain("ProfileBase");
    unmount();
  });
});
