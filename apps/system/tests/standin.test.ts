// What the system offers no way for, done by a shortcut the person linked to it (ADR 0900): Night
// Shift, True Tone, the keyboard's backlight, Low Power Mode, and Bluetooth and do-not-disturb where
// the system has no way. The shortcut runs for whoever asked, so its own tier decides; what it did is
// said by its name and never as more than is known; with none, the pane and the page that links one.
import { describe, expect, it } from "vitest";
import { CONTROLS, DOES } from "../../shortcuts/ui/shortcuts.js";
import { NO_WAY } from "../ui/devices.js";
import { LINK, PANES } from "../ui/standin.js";
import { type Linked, mount } from "./harness";

const linked = (control: string, does: string, name = `${control} ${does}`): Linked => ({
  name,
  command: `desk.shortcuts.run-${name.length.toString(16).padStart(8, "0")}`,
  control,
  does,
});

/** A desk with `chosen`, where the system has no way for Bluetooth and do-not-disturb either. */
async function withShortcuts(chosen: Linked[], prints?: string) {
  const runs: Array<[string, unknown]> = [];
  const ran = (name: string, args: unknown) => {
    runs.push([name, args]);
    return { shortcut: name, ...(prints ? { output: prints } : {}) };
  };
  const desk = await mount(["bluetooth", "focus"], { chosen, ran });
  const run = (name: string, args: Record<string, unknown>) =>
    desk.host.invoke(`endue.system.${name}`, args) as Promise<Record<string, unknown>>;
  /** Every run the app asked the desk for, as it asked. */
  const asked = () =>
    desk.host.calls
      .filter((c) => c.method === "cmd.invoke")
      .map((c) => c.params as { id: string; args?: unknown; onBehalfOf?: string });
  return { ...desk, runs, run, asked };
}

describe("a shortcut that stands in for a setting", () => {
  it("runs for whoever asked, told on or off, and says which one ran", async () => {
    const both = linked("night-shift", "input", "나이트 시프트");
    const { runs, run, asked, invokeAs, of } = await withShortcuts([both]);
    expect(await run("night-shift", { on: true })).toEqual({ ran: "나이트 시프트", does: "input" });
    expect(await run("night-shift", { on: false })).toMatchObject({ ran: "나이트 시프트" });
    expect(runs).toEqual([
      ["나이트 시프트", { input: "on" }],
      ["나이트 시프트", { input: "off" }],
    ]);
    // The chosen ones are all that is read, and the person's own ask is nobody else's.
    expect(asked()[0]).toMatchObject({ id: "desk.shortcuts.list", args: { chosen: true } });
    expect(asked().every((c) => c.onBehalfOf === undefined)).toBe(true);
    expect(of("ui.notify")).toEqual([]);

    await invokeAs("agent:eris", "endue.system.night-shift", { on: true });
    expect(asked().at(-1)).toMatchObject({ id: both.command, onBehalfOf: "agent:eris" });
    expect(of("ui.notify").at(-1)?.params.title).toBe("Eris ran your shortcut “나이트 시프트”");
  });

  it("takes the one that only does what was asked before the one that follows its input", async () => {
    const [on, off] = [
      linked("true-tone", "on"),
      linked("true-tone", "off", "Colours as they are"),
    ];
    const either = linked("true-tone", "input", "True Tone by its input");
    const { runs, run } = await withShortcuts([either, on, off]);
    await run("true-tone", { on: true });
    await run("true-tone", { on: false });
    expect(runs).toEqual([
      [on.name, {}],
      [off.name, {}],
    ]);
  });

  it("never runs one that does the other thing, nor one for another setting", async () => {
    const chosen = [linked("low-power", "on"), linked("night-shift", "off", "Warm light away")];
    const { runs, run } = await withShortcuts(chosen);
    const none = { unsupported: true, pane: "battery", link: LINK };
    expect(await run("low-power", { on: false })).toEqual(none);
    expect(await run("night-shift", { on: true })).toEqual({ ...none, pane: "displays" });
    expect(runs).toEqual([]);
  });

  it("gives the keyboard's backlight its level; none at all is off", async () => {
    const level = linked("keyboard-backlight", "input", "Keys");
    const off = linked("keyboard-backlight", "off", "Keys dark");
    const { runs, run } = await withShortcuts([level, off]);
    for (const at of [40, 100, 0]) await run("keyboard-backlight", { level: at });
    expect(runs).toEqual([
      ["Keys", { input: "40" }],
      ["Keys", { input: "100" }],
      ["Keys dark", {}],
    ]);
    // One that only turns it on is said to do no more than that.
    const only = await withShortcuts([linked("keyboard-backlight", "on", "Keys lit")]);
    expect(await only.run("keyboard-backlight", { level: 40 })).toEqual({
      ran: "Keys lit",
      does: "on",
    });
    expect(await only.run("keyboard-backlight", { level: 0 })).toMatchObject({ unsupported: true });
  });

  it("does Bluetooth and do-not-disturb where the system has no way, Bluetooth read after", async () => {
    const chosen = [linked("bluetooth", "off"), linked("focus", "input", "Focus")];
    const { runs, run, of } = await withShortcuts(chosen, "done");
    expect(await run("bluetooth", { on: false })).toEqual({
      ran: "bluetooth off",
      does: "off",
      output: "done",
      bluetooth: { on: true, devices: [{ name: "AirPods", connected: true }] },
    });
    expect(of("system.state").at(-1)?.params).toMatchObject({ radios: true });
    expect(await run("focus", { on: true })).toEqual({
      ran: "Focus",
      does: "input",
      output: "done",
    });
    expect(runs.map(([name]) => name)).toEqual(["bluetooth off", "Focus"]);

    // Where the system has a way, no shortcut takes its place.
    const able = await mount([], { chosen, ran: () => expect.fail("the system does it") });
    const done = await able.host.invoke("endue.system.focus", { on: true });
    expect(done).toHaveProperty("after");
  });

  it("a shortcut that fails, or that the person said no to, is not said to have run", async () => {
    const chosen = [linked("night-shift", "on", "Warm light")];
    const ran = () => {
      throw new Error("the shortcut asked a question and nobody answered");
    };
    const { host, of } = await mount([], { chosen, ran });
    await expect(host.invoke("endue.system.night-shift", { on: true })).rejects.toThrow(
      /nobody answered/,
    );
    expect(of("ui.notify")).toEqual([]);
  });

  it("on the page the person hears which one ran, and only then no pane opens", async () => {
    const { app, of, said, runs } = await withShortcuts([linked("bluetooth", "on", "Radio on")]);
    await app.page.run("bluetooth", { on: true });
    expect(runs).toEqual([["Radio on", {}]]);
    expect(said.at(-1)).toBe("Ran your shortcut “Radio on”.");
    expect(of("system.act")).toEqual([]);
    await app.page.run("bluetooth", { on: false });
    expect(of("system.act").at(-1)?.params).toMatchObject({ act: "open-settings" });
  });
});

it("without shortcuts on this computer only the pane is offered", async () => {
  const { host } = await mount(["bluetooth"]);
  for (const [name, pane] of Object.entries(PANES)) {
    if (name === "focus") continue;
    const args = name === "keyboard-backlight" ? { level: 10 } : { on: true };
    expect(await host.invoke(`endue.system.${name}`, args)).toEqual({ unsupported: true, pane });
  }
});

it("the Shortcuts page offers exactly the settings that a shortcut may stand in for", () => {
  expect([...CONTROLS]).toEqual(Object.keys(PANES));
  for (const name of NO_WAY) expect(CONTROLS).toContain(name);
  expect([...DOES]).toEqual(["on", "off", "input"]);
});
