// @vitest-environment jsdom

import type { SystemState } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hubFor } from "../promise/hub";
import { card, MINUTE, mount, NOW, parts, type Rig, SYSTEM, settle, tileOf } from "./rail-fixtures";
import { SYSTEM_RADIOS, SYSTEM_STATE } from "./rail-sources";
import { sampleState } from "./state";

describe("the rail's live tiles (ADR 0710)", () => {
  let rig: Rig;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
    hubFor(rig.store).setTimers([]);
  });

  it("stands in groups: the day, then the computer, then Arrange", async () => {
    rig = mount({ system: SYSTEM, unread: () => 2 });
    await settle();
    expect(parts(rig.root)).toEqual([
      "clock",
      "separator",
      "notify",
      "sound",
      "power",
      "listen",
      "separator",
      "arrange",
    ]);
  });

  it("leaves out what a desk cannot fill: no sound, battery or notifications in a browser", async () => {
    rig = mount();
    await settle();
    expect(parts(rig.root)).toEqual(["clock", "listen", "separator", "arrange"]);
  });

  it("shows one value and one word, and the time without moving on its own", async () => {
    rig = mount({ system: SYSTEM, unread: () => 2 });
    await settle();
    const clock = tileOf(rig.root, "clock");
    expect(clock?.querySelector(".rail-value")?.textContent).toBe("16:40");
    expect(clock?.querySelector(".rail-word")?.textContent).toBe("Sat");
    expect(clock?.querySelector(".rail-amount")).toBeNull();
    expect(tileOf(rig.root, "notify")?.querySelector(".rail-value")?.textContent).toBe("2");
  });

  it("draws the sound's level and the battery's charge as the border, from the top's middle", async () => {
    rig = mount({ system: SYSTEM });
    await settle();
    const fill = (id: string) =>
      tileOf(rig.root, id)?.querySelector(".rail-amount-fill")?.getAttribute("stroke-dasharray");
    expect(fill("sound")).toBe("60 40");
    expect(fill("power")).toBe("82 18");
    expect(
      tileOf(rig.root, "power")?.querySelector(".rail-amount-fill")?.getAttribute("pathLength"),
    ).toBe("100");
  });

  it("takes a colour only when it needs the person", async () => {
    rig = mount({ system: { ...SYSTEM, power: { battery: true, charge: 8, charging: false } } });
    await settle();
    expect(tileOf(rig.root, "power")?.dataset.tone).toBe("danger");
    expect(tileOf(rig.root, "sound")?.dataset.tone).toBeUndefined();
    expect(tileOf(rig.root, "clock")?.dataset.tone).toBeUndefined();
  });

  it("follows the notification count as the centre tells it", async () => {
    let unread = 0;
    rig = mount({ unread: () => unread });
    await settle();
    expect(tileOf(rig.root, "notify")?.querySelector(".rail-value.is-glyph")).not.toBeNull();
    unread = 4;
    rig.told();
    expect(tileOf(rig.root, "notify")?.querySelector(".rail-value")?.textContent).toBe("4");
  });

  it("opens the notification centre on a press, not a card", async () => {
    rig = mount({ unread: () => 3 });
    await settle();
    tileOf(rig.root, "notify")?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.notify.history", undefined);
    expect(rig.store.get().popover).toBeNull();
    expect(tileOf(rig.root, "notify")?.hasAttribute("aria-expanded")).toBe(false);
  });
});

describe("a tile's card", () => {
  let rig: Rig;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
    hubFor(rig.store).setTimers([]);
  });

  it("the sound's: quieter, louder and mute, shown at once and then sent", async () => {
    rig = mount({ system: SYSTEM });
    await settle();
    tileOf(rig.root, "sound")?.click();
    expect(rig.store.get().popover).toBe("sound");
    expect(tileOf(rig.root, "sound")?.getAttribute("aria-expanded")).toBe("true");
    const sound = card(rig.root, "sound");
    expect(sound?.querySelector(".rail-card-title")?.textContent).toBe('tileSoundAt {"n":60}');
    sound?.querySelector<HTMLButtonElement>("[data-key=rail-louder]")?.click();
    expect(tileOf(rig.root, "sound")?.querySelector(".rail-value")?.textContent).toBe("70");
    expect(rig.run).toHaveBeenCalledWith("endue.system.volume", { change: 10 });
    card(rig.root, "sound")?.querySelector<HTMLButtonElement>("[data-key=rail-mute]")?.click();
    expect(rig.run).toHaveBeenCalledWith("endue.system.mute", { muted: true });
    expect(card(rig.root, "sound")?.querySelector("[data-key=rail-play]")).not.toBeNull();
  });

  it("the battery's: Wi-Fi and Bluetooth switches, light or dark, the System app", async () => {
    rig = mount({ system: SYSTEM });
    await settle();
    tileOf(rig.root, "power")?.click();
    const power = card(rig.root, "power");
    expect(power?.textContent).toContain("Buds");
    power?.querySelector<HTMLButtonElement>("[data-key=rail-wifi]")?.click();
    expect(rig.run).toHaveBeenCalledWith("endue.system.wifi", { on: false });
    card(rig.root, "power")
      ?.querySelector<HTMLButtonElement>("[data-key=rail-appearance]")
      ?.click();
    expect(rig.run).toHaveBeenCalledWith("endue.system.appearance", { appearance: "light" });
  });

  it("reads the computer from the core, so a look never wakes the System app", async () => {
    // Running endue.system.state woke the app, and its window opened at a start and again after
    // the person closed it (ADR 0782); a change made on a card still goes through the app.
    rig = mount({ system: SYSTEM });
    await settle();
    const looks = rig.call.mock.calls.filter(([method]) => method === "system.state");
    expect(looks.map(([, params]) => params)).toEqual(
      expect.arrayContaining([
        { scope: { permission: "system:read" } },
        { scope: { permission: "system:read" }, radios: true },
      ]),
    );
    const ran = rig.run.mock.calls.map(([id]) => id);
    expect(ran).not.toContain("endue.system.state");
    expect(ran).not.toContain("endue.system.radios");
    expect(tileOf(rig.root, "sound")?.querySelector(".rail-value")?.textContent).toBe("60");
  });

  it("looks at the computer once the desk has started, one look at a time", async () => {
    // A look takes 0.3 to 1 s on a Mac, and the desk's calls after it wait up to 250 ms for it
    // (ADR 0169): the sound's and the radios' looks at a start held the agent directory 500 ms.
    let start = () => {};
    const started = new Promise<void>((done) => {
      start = done;
    });
    const asked: unknown[] = [];
    let answer: (state: SystemState) => void = () => {};
    rig = mount({
      started,
      has: [SYSTEM_STATE, SYSTEM_RADIOS],
      call: (method, params) => {
        if (method !== "system.state") return undefined;
        asked.push(params);
        return new Promise<SystemState>((done) => {
          answer = done;
        });
      },
    });
    await settle();
    expect(asked).toEqual([]);
    start();
    await settle();
    expect(asked).toEqual([{ scope: { permission: "system:read" } }]);
    answer(SYSTEM);
    await settle();
    expect(asked).toEqual([
      { scope: { permission: "system:read" } },
      { scope: { permission: "system:read" }, radios: true },
    ]);
    expect(tileOf(rig.root, "sound")?.querySelector(".rail-value")?.textContent).toBe("60");
  });

  it("the clock's: timers to start where Eris keeps promises", async () => {
    rig = mount({ has: ["desk.promise.add"] });
    await settle();
    tileOf(rig.root, "clock")?.click();
    card(rig.root, "clock")?.querySelector<HTMLButtonElement>("[data-key=rail-timer-5]")?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.promise.add", {
      timer: true,
      inMinutes: 5,
      about: 'cardTimerAbout {"n":5}',
    });
  });

  it("the clock's: asks to read the calendar only when the person has not let it", async () => {
    rig = mount({ call: (method) => (method === "perm.query" ? { grants: [] } : undefined) });
    await settle();
    tileOf(rig.root, "clock")?.click();
    expect(card(rig.root, "clock")?.querySelector("[data-key=rail-calendar-ask]")).not.toBeNull();
    // Asking nobody: only perm.query, never perm.request, until the person presses.
    expect(rig.call.mock.calls.map(([method]) => method)).toEqual(["perm.query"]);
  });

  it("the clock's: today's events once the calendar is read, and the next one on the tile", async () => {
    const event = (title: string, start: number, end: number) => ({
      kind: "event",
      id: title,
      title,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    });
    rig = mount({
      call: (method) =>
        method === "perm.query"
          ? { grants: [{ permission: "data:read" }] }
          : {
              items: [
                event("Design review", NOW + 8 * MINUTE, NOW + 38 * MINUTE),
                event("Dinner", NOW + 140 * MINUTE, NOW + 200 * MINUTE),
              ],
            },
    });
    await settle();
    const clock = tileOf(rig.root, "clock");
    expect(clock?.dataset.tone).toBe("warning");
    expect(clock?.querySelector(".rail-word")?.textContent).toBe('tileSoon {"n":8}');
    clock?.click();
    const rows = [...(card(rig.root, "clock")?.querySelectorAll(".pop-row") ?? [])].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual(["16:48Design review", "19:00Dinner"]);
  });

  it("a timer's: shows while one runs and cancels it", async () => {
    rig = mount({ has: ["desk.promise.cancel"] });
    await settle();
    expect(tileOf(rig.root, "timer")).toBeNull();
    hubFor(rig.store).setTimers([{ id: "t1", label: "Tea", at: NOW + 150_000, length: 300_000 }]);
    const timer = tileOf(rig.root, "timer");
    expect(timer?.querySelector(".rail-value")?.textContent).toBe("2:30");
    timer?.click();
    card(rig.root, "timer")
      ?.querySelector<HTMLButtonElement>("[data-key=rail-timer-cancel-t1]")
      ?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.promise.cancel", { id: "t1" });
  });

  it("the work's: each task, while any works", async () => {
    rig = mount();
    await settle();
    expect(tileOf(rig.root, "progress")).toBeNull();
    rig.store.set({
      tasks: [
        {
          id: "a2a_1",
          sourceAgentId: "eris",
          targetAgentId: "writer",
          status: "input_required",
          goal: "Draft the brief",
          depth: 1,
          maxDepth: 3,
          messageCount: 1,
          insertedAt: "2026-12-12T07:00:00Z",
          updatedAt: "2026-12-12T07:00:00Z",
        },
      ],
    });
    const progress = tileOf(rig.root, "progress");
    expect(progress?.dataset.tone).toBe("warning");
    progress?.click();
    expect(card(rig.root, "progress")?.textContent).toContain("Draft the brief");
  });
});

describe("the sound tile under the wheel", () => {
  let rig: Rig;
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
    vi.useRealTimers();
  });

  it("turns the volume by notches, shown at once and sent once the wheel rests", async () => {
    rig = mount({ system: SYSTEM });
    await settle();
    const wheel = (deltaY: number) =>
      tileOf(rig.root, "sound")?.dispatchEvent(
        new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true }),
      );
    wheel(-100);
    wheel(-100);
    expect(tileOf(rig.root, "sound")?.querySelector(".rail-value")?.textContent).toBe("70");
    expect(rig.run).not.toHaveBeenCalledWith("endue.system.volume", expect.anything());
    vi.advanceTimersByTime(120);
    expect(rig.run).toHaveBeenCalledWith("endue.system.volume", { change: 10 });
  });
});

describe("listening on the rail", () => {
  it("is always there, on with Eris's star while she listens", async () => {
    const rig = mount({ state: sampleState("en", 0) });
    await settle();
    const listen = () => tileOf(rig.root, "listen");
    expect(listen()?.classList.contains("is-on")).toBe(true);
    expect(listen()?.dataset.tone).toBe("star");
    expect(listen()?.getAttribute("aria-pressed")).toBe("true");
    rig.store.set({ listening: false });
    expect(listen()?.classList.contains("is-on")).toBe(false);
    expect(listen()?.getAttribute("aria-pressed")).toBe("false");
    expect(listen()?.getAttribute("aria-label")).toBe("listenOff");
    rig.dispose();
    rig.root.remove();
  });
});

describe("the tooltip (#292)", () => {
  it("names a tile on hover and on focus, not while its card is open", async () => {
    const rig = mount({ system: SYSTEM });
    await settle();
    const tooltip = rig.root.querySelector<HTMLElement>("#rail-tooltip");
    const sound = () => tileOf(rig.root, "sound");
    expect(tooltip?.getAttribute("role")).toBe("tooltip");
    expect(tooltip?.hidden).toBe(true);
    sound()?.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(tooltip?.hidden).toBe(false);
    expect(tooltip?.textContent).toBe('tileSoundAt {"n":60}');
    expect(tooltip?.dataset.edge).toBe("right");
    sound()?.click();
    expect(tooltip?.hidden).toBe(true);
    sound()?.click();
    expect(tooltip?.hidden).toBe(false);
    rig.root.querySelector(".rail")?.dispatchEvent(new Event("pointerleave"));
    expect(tooltip?.hidden).toBe(true);
    sound()?.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(tooltip?.hidden).toBe(false);
    sound()?.dispatchEvent(new Event("focusout", { bubbles: true }));
    expect(tooltip?.hidden).toBe(true);
    expect(rig.root.querySelector(".rail [title]")).toBeNull();
    rig.dispose();
    rig.root.remove();
  });
});
