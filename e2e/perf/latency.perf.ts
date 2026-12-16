// Input latency on the Default profile (fresh data folder, no dev app): the palette's key, Mod+K
// (Command+K on macOS, Control+K elsewhere), to the desk's talk line open, where the desk is
// searched (ADR 0732), and the surface focus switch
// (Control+Tab, desk.display.focus-next) to the focus moved, each the p95 of 60 tries after two
// warm-ups. Before the focus is timed it goes round every surface once: the first time some take it
// is several times slower, and a third of the tries would be a first.
// Each key goes in through the compositor's input, as the person's do (the desk's keys reach the
// page relayed from the window in use), and lib/probe.ts times it inside the shell page from then;
// where the desk has no compositor, the key goes to the page straight, and one that reached the desk
// through an app's frame instead is pressed again and listed in `throughFrames`. RT-16's 16 ms is
// printed beside, not a gate.
import { browser } from "@wdio/globals";
import { shellReady } from "../support/desk";
import { openApps } from "../support/windows";
import { percentile, round1 } from "./lib/stats";
import { APPS } from "./support/apps";
import { measured as save } from "./support/out";
import { type Change, focusedSurface, talkLineOpen, timed } from "./support/probe";

const WARM_UP = 2;
const TRIES = 60;
/** The desk's Mod key on this OS. */
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const FOCUS_NEXT = ["Control", "Tab"];

async function tries(change: Change, keys: string[], undo: () => Promise<void>) {
  const times: number[] = [];
  const throughFrames: string[] = [];
  for (let n = 0; n < WARM_UP + TRIES; n++) {
    const press = await timed(change, keys, `${keys.join("+")} (try ${n + 1})`, undo);
    if (n >= WARM_UP) times.push(round1(press.ms));
    throughFrames.push(...press.throughFrames);
    await browser.pause(100);
  }
  return { times, throughFrames };
}

/** Give every surface the focus once. */
async function goRound() {
  const seen = new Set<string>();
  for (let at = ""; !seen.has(at); at = await focusedSurface()) {
    seen.add(at);
    await timed("focus", FOCUS_NEXT, "the first turn", async () => {});
    await browser.pause(100);
  }
}

describe("input latency: the palette and the focus switch, p95 of 60", () => {
  it("measures both from the key to the frame that shows the change", async () => {
    await shellReady();
    await openApps(...APPS);
    const palette = await tries("palette", [MOD, "k"], async () => {
      await browser.keys("Escape");
      await browser.waitUntil(async () => !(await talkLineOpen()), {
        timeout: 5_000,
        timeoutMsg: "Escape did not close the talk line",
      });
    });
    await goRound();
    const focus = await tries("focus", FOCUS_NEXT, async () => {});
    save("latency", {
      inputLatency: {
        paletteP95Ms: percentile(palette.times, 0.95),
        focusP95Ms: percentile(focus.times, 0.95),
        tries: TRIES,
        palette: palette.times,
        focus: focus.times,
        throughFrames: { palette: palette.throughFrames, focus: focus.throughFrames },
      },
    });
  });
});
