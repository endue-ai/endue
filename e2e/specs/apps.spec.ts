// An app from DESK_DEV_APPS (e2e/fixtures/app-e2e-hello, id e2e.hello) is listed by the Apps
// list (endue.sidebar) and turned off and on there, under the desk shell. The shell has no app list
// of its own (its drawer holds its windows, dropped files and Eris's recent screens; ADR 0028 keeps the
// list in apps/sidebar), so the spec drives endue.sidebar in its normal shell window (ADR 0083).
// That needs the Default profile, which turns
// nothing off: e2e/fixtures/init-no-first-run.yaml keeps it and holds the first run off, so no overlay
// covers the shell. apps/shell's sample profiles turn endue.sidebar, endue.dock and endue.toolbar
// off; e2e.hello still mounts there, but nothing on the shell lists it, so no spec runs under them.
//
// The checkbox is reached and toggled from the keyboard, the way a keyboard user does it: the desk's
// focus cycling (Control+Tab, desk.display.focus-next) to the list's surface, Tab through the list in
// its frame, then Space. Keyboard navigation reaches rows scrolled out of a compact window. The list
// is an off-screen browser of its own (#52): Tab and Space go to its page, as WebDriver sent them
// into its frame on Stage 1's windowed desk.
// Not Element Send Keys:
// WebKitWebDriver answers "element not interactable" for the checkbox, since the focus it moves by
// script does not land inside the app's cross-origin frame. The drawer button staying closed shows
// that the keys reached the list, not the shell.
import { $, browser, expect } from "@wdio/globals";
import {
  drawerButton,
  expectSurface,
  focusedSurface,
  inFrame,
  shellReady,
  waitForData,
} from "../support/desk";
import { deskNow } from "../support/windows";

const HELLO = "e2e.hello";
const SIDEBAR = "endue.sidebar";

/** The list's checkbox for e2e.hello (rows carry the name). Fresh each time: the list re-renders. */
const toggle = () => $("[data-testid=apps]").$("label*=E2E Hello").$("input[type=checkbox]");

type Apps = { enabled?: Record<string, boolean> };

/** Move the keyboard focus to the Apps list's surface with the desk's focus cycling. */
async function focusList(): Promise<void> {
  const { windows } = await deskNow();
  const stops = windows.reduce((sum, win) => sum + Math.max(1, win.panes.length), 0);
  const visited = [];
  for (let presses = 0; presses <= stops; presses++) {
    const before = await focusedSurface();
    if (before === SIDEBAR) return;
    visited.push(before);
    await browser.keys(["Control", "Tab"]);
    await browser.waitUntil(async () => (await focusedSurface()) !== before, {
      timeout: 5_000,
      timeoutMsg: `Control+Tab did not move the focus on from ${before}`,
    });
  }
  throw new Error(
    `Control+Tab never brought the focus to ${SIDEBAR} after visiting ${visited.join(", ")}`,
  );
}

/** Tab from the list's surface through its rows until e2e.hello's checkbox holds the focus. */
async function tabToHello(): Promise<void> {
  await focusList();
  await inFrame(SIDEBAR, async () => {
    const controls = await browser.execute(
      () =>
        document.querySelectorAll("input:enabled, button:enabled, [href], [tabindex='0']").length,
    );
    for (let presses = 0; presses <= controls && !(await toggle().isFocused()); presses++) {
      await browser.keys("Tab");
    }
    await expect(toggle()).toBeFocused();
  });
}

describe("apps: the Apps list in a normal window (endue.sidebar, Default profile)", () => {
  it("an app from DESK_DEV_APPS is listed under the shell and turned off and on from the keyboard", async () => {
    await shellReady();
    await expectSurface(HELLO);
    const sidebar = (await deskNow()).windows.find((w) => w.panes.some((p) => p.app === SIDEBAR));
    expect(sidebar?.state).toBe("normal");
    await expect(drawerButton()).toHaveAttribute("aria-expanded", "false");
    await inFrame(SIDEBAR, () => expect(toggle()).toBeChecked());

    // Off: Space on the checked box.
    await tabToHello();
    await inFrame(SIDEBAR, () => browser.keys("Space"));
    await inFrame(SIDEBAR, () => expect(toggle()).not.toBeChecked());
    await expectSurface(HELLO, false);
    await expect(drawerButton()).toHaveAttribute("aria-expanded", "false");
    await waitForData(
      "apps.json",
      (value) => (value as Apps | undefined)?.enabled?.[HELLO] === false,
      `enabled["${HELLO}"] === false`,
    );

    // On again: the list re-rendered, so Tab to the new row's box and press Space.
    await tabToHello();
    await inFrame(SIDEBAR, () => browser.keys("Space"));
    await inFrame(SIDEBAR, () => expect(toggle()).toBeChecked());
    await expectSurface(HELLO);
    // Mounted again: its page loaded and its bridge answered.
    await inFrame(HELLO, () =>
      expect($("[data-testid=bridge]")).toHaveText(expect.stringContaining("bridge: ok")),
    );
    await expect(drawerButton()).toHaveAttribute("aria-expanded", "false");
  });
});
