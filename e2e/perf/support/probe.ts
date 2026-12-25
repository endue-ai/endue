// Input to screen, measured in the shell page: lib/probe.ts holds the page side and says what is
// timed. Each press takes the keyboard for the shell page, arms the probe, presses the keys (through
// the compositor's input where the desk has one, else straight to the page), waits for what the
// probe saw and undoes the change; a press that went through a frame is pressed again.
import { browser } from "@wdio/globals";
import { shellCommand } from "../../support/compositor";
import {
  armProbe,
  type Change,
  feedKeys,
  keyEvents,
  talkLineOpen as lineOpen,
  type Probe,
  pressUntilTimed,
  readProbe,
  takeKeyboard,
} from "../lib/probe";

let compositor: Promise<boolean> | undefined;
/** Whether the desk takes input through its compositor: its input state answers. */
const viaCompositor = () =>
  (compositor ??= shellCommand("compositor_input_state").then(
    () => true,
    () => false,
  ));

export type { Change };

/** Press `keys` until the shell page times a press: its time, and the frames earlier ones went to. */
export function timed(change: Change, keys: string[], what: string, undo: () => Promise<void>) {
  return pressUntilTimed(async () => {
    const holder = await browser.execute(takeKeyboard);
    if (holder !== null) throw new Error(`${what}: the keyboard stays in ${holder}'s frame`);
    await browser.execute(armProbe, change);
    const fed = (await viaCompositor()) && (await browser.execute(feedKeys, keyEvents(keys)));
    if (!fed) await browser.keys(keys);
    const probe = await seen(what);
    await undo();
    return probe;
  }, what);
}

/** What the armed probe saw: the key's time once its change was painted, or the frame it went to. */
async function seen(what: string): Promise<Probe> {
  let probe: Probe = {};
  await browser.waitUntil(
    async () => {
      probe = await browser.execute(readProbe);
      return typeof probe.ms === "number" || typeof probe.frame === "string";
    },
    { timeout: 5_000, interval: 20, timeoutMsg: `${what}: the change never showed` },
  );
  return probe;
}

/** Whether the desk's talk line is open for typing. */
export function talkLineOpen(): Promise<boolean> {
  return browser.execute(lineOpen);
}

/** The surface whose place has the focus, "" when none has. */
export function focusedSurface(): Promise<string> {
  return browser.execute(
    () => document.activeElement?.closest("[data-surface]")?.getAttribute("data-surface") ?? "",
  );
}
