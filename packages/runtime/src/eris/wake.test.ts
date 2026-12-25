// Hey Eris through the desk's wake engine (#1120, ADR 0503): with it on, the runtime holds one wake
// capture and nothing more; her name starts a spoken turn on that capture's own ear; once the turn
// is over the next wake capture opens; off, locked, or a mode that keeps the microphone off or to
// push-to-talk, there is none. A name never learned is learned first.
import { describe, expect, it } from "vitest";
import type { CaptureOptions, MicCapture } from "../bridge/types";
import type { Ear } from "./talk";
import { Hey, type HeyDeps } from "./wake";

interface Open {
  options: CaptureOptions | undefined;
  stopped: boolean;
  wake(): void;
}

function desk(answer: "ok" | "unlearned" | null = "ok") {
  const opened: Open[] = [];
  const state = {
    on: true,
    resting: true,
    mic: "wake-word" as "wake-word" | "off" | "push",
    turns: 0,
    learned: 0,
    answer: answer as "ok" | "unlearned" | null,
  };
  const deps: HeyDeps = {
    on: () => state.on,
    resting: () => state.resting,
    mic: () => state.mic,
    lang: () => "en",
    capture: async (_onFrame, _onEnded, options) => {
      if (state.answer !== "ok") {
        const got = state.answer;
        state.answer = "ok";
        return got;
      }
      const open: Open = {
        options,
        stopped: false,
        wake: () => options?.onWake?.(0.8),
      };
      opened.push(open);
      const capture: MicCapture = {
        captureId: `w${opened.length}`,
        stop: async () => {
          open.stopped = true;
          options?.onHeard?.("", true);
        },
      };
      return capture;
    },
    turn: () => {
      state.turns += 1;
    },
    learn: async () => {
      state.learned += 1;
      return true;
    },
  };
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const live = () => opened.filter((o) => !o.stopped);
  return { deps, state, opened, live, settle };
}

describe("Hey Eris", () => {
  it("holds one wake capture that hears nothing but her name", async () => {
    const d = desk();
    const hey = new Hey(d.deps);
    hey.sync();
    hey.sync();
    await d.settle();
    hey.sync();
    expect(d.live()).toHaveLength(1);
    expect(d.live()[0]?.options).toMatchObject({ wakeWord: true, transcribe: { lang: "en" } });
    expect(hey.take()).toBeUndefined();
    hey.dispose();
    await d.settle();
    expect(d.live()).toHaveLength(0);
  });

  it("starts a spoken turn on the wake capture's own ear, then listens for her name again", async () => {
    const d = desk();
    const hey = new Hey(d.deps);
    hey.sync();
    await d.settle();
    d.opened[0]?.wake();
    expect(d.state.turns).toBe(1);
    const ear = hey.take() as Ear;
    expect(ear.live).toBe(true);
    expect(hey.take()).toBeUndefined();
    // The turn holds the capture; no second one opens while she listens.
    d.state.resting = false;
    hey.sync();
    await d.settle();
    expect(d.opened).toHaveLength(1);
    await ear.close();
    d.state.resting = true;
    hey.sync();
    await d.settle();
    expect(d.live()).toHaveLength(1);
    expect(d.opened).toHaveLength(2);
    hey.dispose();
  });

  it("holds no capture while off, locked, or in a mode whose microphone is off or push", async () => {
    for (const pause of ["off", "locked", "mic-off", "mic-push"] as const) {
      const d = desk();
      const hey = new Hey(d.deps);
      hey.sync();
      await d.settle();
      expect(d.live()).toHaveLength(1);
      if (pause === "off") d.state.on = false;
      if (pause === "locked") hey.setLocked(true);
      if (pause === "mic-off") d.state.mic = "off";
      if (pause === "mic-push") d.state.mic = "push";
      hey.sync();
      await d.settle();
      expect(d.live(), pause).toHaveLength(0);
      if (pause === "locked") {
        hey.setLocked(false);
        hey.sync();
        await d.settle();
        expect(d.live()).toHaveLength(1);
      }
      hey.dispose();
    }
  });

  it("learns her name first when none is learned, then listens", async () => {
    const d = desk("unlearned");
    const hey = new Hey(d.deps);
    hey.sync();
    await d.settle();
    expect(d.state.learned).toBe(1);
    hey.sync();
    await d.settle();
    expect(d.live()).toHaveLength(1);
    hey.dispose();
  });

  it("gives up without a microphone until it is turned off and on again", async () => {
    const d = desk(null);
    const hey = new Hey(d.deps);
    hey.sync();
    await d.settle();
    hey.sync();
    await d.settle();
    expect(d.opened).toHaveLength(0);
    d.state.on = false;
    hey.sync();
    d.state.on = true;
    hey.sync();
    await d.settle();
    expect(d.live()).toHaveLength(1);
    hey.dispose();
  });
});
