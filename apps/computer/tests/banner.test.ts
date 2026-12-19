// The banner while an agent operates the computer (ADR 0123): it shows from her first act, says
// what she does and where, stays between acts, says when she waits for the person's hands
// (ADR 0784), says Stopped after the stop until Resume, and leaves the person's own acts alone.
// Stop and Resume go back to the desk.
import { describe, expect, it, vi } from "vitest";
import { bannerModel, firstActivity, HIDDEN } from "../ui/banner.js";
import { LINGER } from "../ui/page.js";
import { mount } from "./harness";
import { say } from "./say";

const acting = {
  state: "acting",
  caller: "endue.computer",
  agent: "eris",
  action: "click left at (120, 340)",
  app: "Safari",
};

describe("the banner", () => {
  it("shows while Eris operates the computer, with what she does", () => {
    const shown = bannerModel(HIDDEN, acting, say);
    expect(shown).toEqual({
      visible: true,
      stopped: false,
      title: say("banner.using", { who: "Eris" }),
      detail: say("banner.actingIn", { what: "click left at (120, 340)", app: "Safari" }),
    });
    const done = bannerModel(shown, { ...acting, state: "done" }, say);
    expect(done.visible).toBe(true);
    expect(done.detail).toBe(
      say("banner.didIn", { what: "click left at (120, 340)", app: "Safari" }),
    );
    const mira = bannerModel(HIDDEN, { ...acting, agent: "mira" }, say);
    expect(mira.title).toBe(say("banner.using", { who: "Mira" }));
  });

  it("says she waits while the person uses the mouse or keys, then what she does again", () => {
    const shown = bannerModel(HIDDEN, acting, say);
    const waiting = bannerModel(shown, { ...acting, state: "waiting" }, say);
    expect(waiting).toEqual({
      visible: true,
      stopped: false,
      title: say("banner.using", { who: "Eris" }),
      detail: say("banner.waiting"),
    });
    expect(bannerModel(waiting, acting, say).detail).toBe(shown.detail);
  });

  it("leaves the person's own acts alone", () => {
    expect(bannerModel(HIDDEN, { state: "acting", caller: "desk", action: "type" }, say)).toBe(
      HIDDEN,
    );
  });

  it("says Stopped after the stop, until Resume", () => {
    const stopped = bannerModel(
      bannerModel(HIDDEN, acting, say),
      { state: "stopped", caller: "core" },
      say,
    );
    expect(stopped).toMatchObject({ visible: true, stopped: true, title: say("banner.stopped") });
    expect(bannerModel(stopped, acting, say).stopped).toBe(true);
    expect(bannerModel(stopped, { state: "resumed", caller: "desk" }, say)).toEqual(HIDDEN);
  });

  it("says Eris watches the whole time she watches the person, with Done, then goes (ADR 0833)", () => {
    const watching = bannerModel(HIDDEN, { state: "watching", caller: "desk", agent: "eris" }, say);
    expect(watching).toEqual({
      visible: true,
      stopped: false,
      watching: true,
      title: say("banner.watching"),
      detail: say("banner.watchingDetail"),
    });
    expect(bannerModel(watching, { state: "watched", caller: "core", agent: "eris" }, say)).toBe(
      HIDDEN,
    );
    const stopped = bannerModel(watching, { state: "stopped", caller: "core" }, say);
    expect(bannerModel(stopped, { state: "watched", caller: "core" }, say)).toBe(stopped);
  });

  it("keeps the banner up on the page while Eris watches, and adds no row for it", async () => {
    const { host, last } = await mount();
    vi.useFakeTimers();
    try {
      const watching = { state: "watching", caller: "desk", agent: "eris" };
      host.emit({ event: "computer.activity", data: watching as never });
      vi.advanceTimersByTime(LINGER * 3);
      expect(last().banner).toMatchObject({ visible: true, title: say("banner.watching") });
      host.emit({ event: "computer.activity", data: { ...watching, state: "watched" } as never });
      expect(last().banner.visible).toBe(false);
      expect(last().recent).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens with the activity the desk put in its URL", () => {
    const hash = `#${encodeURIComponent(JSON.stringify(acting))}`;
    expect(firstActivity(hash)).toEqual(acting);
    expect(firstActivity("")).toBeNull();
    expect(firstActivity("#not json")).toBeNull();
  });

  it("shows on the Computer page while an agent acts, and its Stop stops", async () => {
    const { host, last, computer, app } = await mount();
    host.emit({ event: "computer.activity", data: acting as never });
    expect(last().banner).toMatchObject({
      visible: true,
      title: say("banner.using", { who: "Eris" }),
    });
    await app.page.stop();
    expect(computer("computer.stop")[0]?.params).toEqual({
      scope: { permission: "computer:control" },
    });
    host.emit({ event: "computer.activity", data: { state: "stopped", caller: "endue.computer" } });
    expect(last().banner.stopped).toBe(true);
    expect(last().stopped).toBe(true);
  });

  it("keeps the banner up on the page while an act waits, and adds no row for it", async () => {
    const { host, last } = await mount();
    vi.useFakeTimers();
    try {
      host.emit({ event: "computer.activity", data: acting as never });
      host.emit({ event: "computer.activity", data: { ...acting, state: "waiting" } as never });
      vi.advanceTimersByTime(LINGER * 3);
      expect(last().banner).toMatchObject({ visible: true, detail: say("banner.waiting") });
      expect(last().recent).toEqual([]);
      host.emit({ event: "computer.activity", data: { ...acting, state: "done" } as never });
      vi.advanceTimersByTime(LINGER);
      expect(last().banner.visible).toBe(false);
      expect(last().recent.map((row: { state: string }) => row.state)).toEqual(["done"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
