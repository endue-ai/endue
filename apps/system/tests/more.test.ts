// endue.system's radios, brightness, do-not-disturb, awake hold and panes (ADR 0471): each command
// maps to system.* in its group; a radio change names the agent's invocation, so the core gives it
// the agent's tier; what the system has no way for answers the pane to offer and opens nothing.
import { describe, expect, it } from "vitest";
import { mount } from "./harness";

const control = (groups: string[]) => ({ permission: "system:control", groups });

describe("the radios and the rest", () => {
  it("reads Wi-Fi and Bluetooth only when asked", async () => {
    const { host, of } = await mount();
    expect(await host.invoke("endue.system.radios")).toEqual({
      wifi: { on: true, network: "Home" },
      bluetooth: { on: true, devices: [{ name: "AirPods", connected: true }] },
    });
    expect(of("system.state").at(-1)?.params).toEqual({
      scope: { permission: "system:read" },
      radios: true,
    });
  });

  it("an agent's radio change names its invocation; brightness and focus do not", async () => {
    const { of, invokeAs } = await mount();
    const wifi = await invokeAs("agent:eris", "endue.system.wifi", { on: false });
    expect(of("system.set").at(-1)?.params).toEqual({
      wifi: false,
      invocationId: wifi,
      scope: control(["radios"]),
    });
    expect(of("ui.notify").at(-1)?.params.title).toBe("Eris turned Wi-Fi off");
    const bluetooth = await invokeAs("agent:eris", "endue.system.bluetooth", { on: true });
    expect(of("system.set").at(-1)?.params).toEqual({
      bluetooth: true,
      invocationId: bluetooth,
      scope: control(["radios"]),
    });
    await invokeAs("agent:eris", "endue.system.brightness", { level: 140 });
    expect(of("system.set").at(-1)?.params).toEqual({
      brightness: 100,
      scope: control(["display"]),
    });
    await invokeAs("agent:eris", "endue.system.focus", { on: true });
    expect(of("system.set").at(-1)?.params).toEqual({ focus: true, scope: control(["focus"]) });
  });

  it("what the system has no way for answers its pane and opens nothing", async () => {
    const { host, of } = await mount(["bluetooth", "focus"]);
    expect(await host.invoke("endue.system.bluetooth", { on: false })).toEqual({
      unsupported: true,
      pane: "bluetooth",
    });
    expect(await host.invoke("endue.system.focus", { on: true })).toEqual({
      unsupported: true,
      pane: "focus",
    });
    expect(of("system.act")).toEqual([]);
    await host.invoke("endue.system.open-settings", { pane: "bluetooth" });
    expect(of("system.act").at(-1)?.params).toMatchObject({
      act: "open-settings",
      pane: "bluetooth",
      scope: control(["radios"]),
    });
    await expect(host.invoke("endue.system.open-settings", { pane: "keychain" })).rejects.toThrow(
      /pane is/,
    );
  });

  it("keeps the computer awake for a reason and lets it sleep again", async () => {
    const { host, of, invokeAs } = await mount();
    const invocationId = await invokeAs("agent:eris", "endue.system.keep-awake", {
      reason: "Building the release",
      run: "run-7",
      minutes: 120,
    });
    expect(of("system.act").at(-1)?.params).toEqual({
      act: "keep-awake",
      reason: "Building the release",
      run: "run-7",
      minutes: 120,
      invocationId,
      scope: control(["power"]),
    });
    await expect(host.invoke("endue.system.keep-awake", { reason: " " })).rejects.toThrow(/why/);
    await host.invoke("endue.system.allow-sleep");
    expect(of("system.act").at(-1)?.params).toMatchObject({
      act: "allow-sleep",
      scope: control(["power"]),
    });
  });
});
