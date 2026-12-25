// The packaged app on a fresh data folder mounts the desk shell: the system layer (profiles, desktops,
// the agent bar) and the mode layer over the runtime. desk_ready is reported on stdout, with nothing on
// the shell's status line for a person, and the first run arrives over the shell as an overlay surface and can be skipped.
// init.yaml is specs/init/v0's template (e2e/fixtures/init.yaml, the Default profile); no brain is
// running. The first run can continue locally when the sign-in page has no network.
import { $, browser, expect } from "@wdio/globals";
import { feed, inputState, shellCommand } from "../support/compositor";
import { appLog, inFrame, MODE, READY, SYSTEM, shellReady } from "../support/desk";
import { drawing } from "../support/frames";
import { deskNow, openApps } from "../support/windows";

const ONBOARDING = "endue.onboarding";

describe("launch: the desk shell on a fresh data folder", () => {
  it("the app mounts the desk shell and reports desk_ready", async () => {
    await shellReady();
    // The system layer: the profile switcher, the desktop switcher and the agent bar.
    for (const part of [".modes", ".desktops", ".sidebar"]) {
      await expect($(`${SYSTEM} ${part}`)).toExist();
    }
    expect(await $(`${MODE} footer.desk-status`).getProperty("textContent")).toBe("");
    // commands/ready.rs prints the same line on the app's stdout once desk.ready resolved
    // (desktop/desk/src/main.ts).
    await browser.waitUntil(async () => appLog().includes(READY), {
      timeout: 10_000,
      timeoutMsg: `the app's stdout has no "${READY}" line`,
    });
  });

  it("opens no app's window (ADR 0456)", async () => {
    expect((await deskNow()).windows).toEqual([]);
  });

  it("the first run arrives over the shell", async () => {
    // An overlay surface on the runtime inside the shell's mode layer, drawn over both layers.
    await expect($(`${MODE} [data-surface="${ONBOARDING}"].desk-surface--overlay`)).toExist({
      wait: 10_000,
    });
    await inFrame(ONBOARDING, () =>
      browser.waitUntil(async () => Boolean(await $("html").getAttribute("data-scene")), {
        timeout: 10_000,
        timeoutMsg: "the onboarding frame never set data-scene",
      }),
    );
  });

  it("decodes the bundled Qwen greeting on a fresh offline home", async () => {
    const greeting = await inFrame(ONBOARDING, () =>
      browser.execute(async () => {
        const url = new URL("./recordings/en-greeting-hello-plain.wav", location.href);
        const response = await fetch(url);
        if (!response.ok) throw Error("missing bundled greeting");
        const context = new OfflineAudioContext(1, 1, 24000);
        const audio = await context.decodeAudioData(await response.arrayBuffer());
        return {
          rate: audio.sampleRate,
          duration: audio.duration,
          audible: audio.getChannelData(0).some((n) => Math.abs(n) > 0.01),
        };
      }),
    );
    expect(greeting.rate).toBe(24000);
    expect(greeting.duration).toBeGreaterThan(0);
    expect(greeting.audible).toBe(true);
  });

  it("the Mac shell saves the model choice independently of the bundled greeting", async function () {
    if (process.platform !== "darwin") return this.skip();
    type Voice = {
      version: string;
      local: boolean;
      ask: boolean;
      neverAsk: boolean;
      phase: string;
    };
    const call = (action: string, change = {}) =>
      shellCommand<Voice>("eris_voice", { action, ...change });
    const { version } = await call("status");
    expect(version).toMatch(/^[a-f0-9]{40}$/);
    expect((await call("choose", { version, local: false, neverAsk: true })).ask).toBe(false);
    const manual = await call("choose", { version, local: true });
    expect(manual.local && manual.neverAsk).toBe(true);
    expect(manual.phase).toBe("idle");
  });

  it("the first run lies over the canvas map", async () => {
    // The map is the compositor's, drawn under the overlays' surfaces (#161): a press on it is
    // the first run's. An empty canvas has no map, so a window opens first.
    await openApps("endue.notes");
    type Map = { shows: boolean; folded?: boolean; outer?: number[] };
    let map: Map | undefined;
    await browser.waitUntil(
      async () => {
        map = (await shellCommand<{ wm: { map: Map } }>("compositor_stats")).wm.map;
        return map.shows && !map.folded;
      },
      { timeoutMsg: "the canvas map never showed open" },
    );
    const [x = 0, y = 0, w = 0, h = 0] = map?.outer ?? [];
    await feed([{ type: "pointerMoved", x: Math.round(x + w / 2), y: Math.round(y + h / 2) }]);
    const { hearing } = (await inputState()).pointer;
    expect(hearing[0] ?? "").toContain("onboarding");
  });

  it("skips the intro and continues to the desk when sign-in is offline", async () => {
    // The first run's timeline moves on the frame's animation frames, which a desk whose display
    // sleeps or whose screen is locked never gets (the page reads visibilityState hidden): the desk
    // draws while the case waits for Skip, clicks it and reads the next scene (#103).
    await drawing(() =>
      inFrame(ONBOARDING, async () => {
        const skip = $("#skip button");
        await skip.waitForDisplayed();
        await expect(skip).toHaveText("Skip intro");
        await skip.click();
        await expect($("html")).toHaveAttribute("data-scene", "sign-in");

        const signIn = $("button=Sign in with endue ID");
        await signIn.waitForDisplayed();
        await browser.setNetworkConditions({ offline: true, latency: 0, throughput: 0 });
        try {
          await browser.waitUntil(() => browser.execute(() => !navigator.onLine));
          await signIn.click();
          await $("button=Continue offline").click();
          await expect($("html")).toHaveAttribute("data-scene", "desk");
        } finally {
          await browser.deleteNetworkConditions();
        }
        await expect($("#formslot .entry")).not.toExist();
      }),
    );
  });
});
