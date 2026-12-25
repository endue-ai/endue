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
// its page, then Space. The compositor routes these keys to the active window. The list's own
// page reports which control holds focus, including rows scrolled out of a compact window.
import { $, browser, expect } from "@wdio/globals";
import { feed, inputState, keyPress } from "../support/compositor";
import {
  drawerButton,
  expectSurface,
  focusedSurface,
  inFrame,
  shellReady,
  waitForData,
} from "../support/desk";
import { chord, KEY } from "../support/gestures";
import { hostOf } from "../support/pages";
import { deskNow, inUse, openApps } from "../support/windows";

const HELLO = "e2e.hello";
const SIDEBAR = "endue.sidebar";

/** The list's checkbox for e2e.hello (rows carry the name). Fresh each time: the list re-renders. */
const toggle = () => $("[data-testid=apps]").$("label*=E2E Hello").$("input[type=checkbox]");

type Apps = { enabled?: Record<string, boolean> };

/** Move the keyboard focus to the Apps list's surface with the desk's focus cycling. */
async function focusList(): Promise<void> {
  const { windows } = await deskNow();
  const list = windows.find((w) => w.panes.some((pane) => pane.app === SIDEBAR));
  if (!list) throw new Error("The Apps list has no window");
  const host = await hostOf(SIDEBAR);
  // A bar or overlay can take the keys while the same canvas window stays in use.
  const position = async () => ({
    window: inUse(await deskNow())?.id,
    surface: await focusedSurface(),
    host: (await inputState()).focused,
  });
  const stops = windows.reduce((sum, win) => sum + Math.max(1, win.panes.length), 0);
  const visited = [];
  for (let presses = 0; presses <= stops; presses++) {
    const focus = await position();
    if (focus.window === list.id || focus.surface === SIDEBAR || (host && focus.host === host)) {
      return;
    }
    const before = JSON.stringify(focus);
    visited.push(before);
    await feed([
      { type: "modifiers", ctrl: true },
      ...keyPress("Tab", "Tab", "\t"),
      { type: "modifiers" },
    ]);
    await browser.waitUntil(async () => JSON.stringify(await position()) !== before, {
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
  const controls = await inFrame(SIDEBAR, () =>
    browser.execute(
      () =>
        document.querySelectorAll("input:enabled, button:enabled, [href], [tabindex='0']").length,
    ),
  );
  for (let presses = 0; presses <= controls; presses++) {
    if (await inFrame(SIDEBAR, () => toggle().isFocused())) return;
    await chord(KEY.tab);
  }
  await inFrame(SIDEBAR, () => expect(toggle()).toBeFocused());
}

describe("apps: the Apps list in a normal window (endue.sidebar, Default profile)", () => {
  it("an app from DESK_DEV_APPS is listed under the shell and turned off and on from the keyboard", async () => {
    await shellReady();
    await openApps(HELLO, SIDEBAR);
    await feed([{ type: "windowFocused", focused: true }]);
    await expectSurface(HELLO);
    const sidebar = (await deskNow()).windows.find((w) => w.panes.some((p) => p.app === SIDEBAR));
    expect(sidebar?.state).toBe("normal");
    await expect(drawerButton()).toHaveAttribute("aria-expanded", "false");
    await inFrame(SIDEBAR, () => expect(toggle()).toBeChecked());

    // Off: Space on the checked box.
    await tabToHello();
    await chord(" ");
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
    await chord(" ");
    await inFrame(SIDEBAR, () => expect(toggle()).toBeChecked());
    await expectSurface(HELLO);
    // Mounted again: its page loaded and its bridge answered.
    await inFrame(HELLO, () =>
      expect($("[data-testid=bridge]")).toHaveText(expect.stringContaining("bridge: ok")),
    );
    await expect(drawerButton()).toHaveAttribute("aria-expanded", "false");
  });
});
