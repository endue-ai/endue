// endue.system's commands map to system.* (ADR 0465, ADR 0470): a change answers the state before
// and after and, made by an agent, is told on a notice whose Undo runs endue.system.restore; an act
// names the invocation it runs for, so the core gives it the agent's tier.
import { describe, expect, it } from "vitest";
import { mount } from "./harness";

const READ = { permission: "system:read" };
const control = (groups: string[]) => ({ permission: "system:control", groups });

describe("the commands", () => {
  it("read the state, and change sound and appearance under their own groups", async () => {
    const { host, of } = await mount();
    expect(await host.invoke("endue.system.state")).toMatchObject({ volume: 50, muted: false });
    expect(of("system.state").at(-1)?.params).toEqual({ scope: READ });

    const turned = (await host.invoke("endue.system.volume", { change: -20 })) as {
      before: { volume: number };
      after: { volume: number };
    };
    expect([turned.before.volume, turned.after.volume]).toEqual([50, 30]);
    expect(of("system.set").at(-1)?.params).toEqual({ volume: 30, scope: control(["sound"]) });
    await host.invoke("endue.system.volume", { level: 140 });
    expect(of("system.set").at(-1)?.params).toEqual({ volume: 100, scope: control(["sound"]) });
    await host.invoke("endue.system.appearance", { appearance: "dark" });
    expect(of("system.set").at(-1)?.params).toEqual({
      appearance: "dark",
      scope: control(["appearance"]),
    });
    await host.invoke("endue.system.mute", { muted: true });
    expect(of("system.set").at(-1)?.params).toEqual({ muted: true, scope: control(["sound"]) });
    // Turning it up while muted unmutes.
    await host.invoke("endue.system.volume", { change: 10 });
    expect(of("system.set").at(-1)?.params).toEqual({
      volume: 100,
      muted: false,
      scope: control(["sound"]),
    });
    // The person's own changes tell no notice.
    expect(of("ui.notify")).toEqual([]);
  });

  it("an agent's change is told with an Undo that puts it back", async () => {
    const { host, of, invokeAs, state } = await mount();
    await invokeAs("agent:eris", "endue.system.volume", { change: -10 });
    expect(state().volume).toBe(40);
    const notice = of("ui.notify").at(-1)?.params as {
      title: string;
      action: { label: string; command: string; args: { result: unknown } };
    };
    expect(notice.title).toBe("Eris set the volume to 40");
    expect(notice.action.label).toBe("Undo");
    expect(notice.action.command).toBe("endue.system.restore");
    await invokeAs("agent:eris", "endue.system.appearance", { appearance: "dark" });
    expect(of("ui.notify").at(-1)?.params.title).toBe("Eris switched the computer to dark mode");

    // The button runs restore as the person, with the notice's args: the volume comes back.
    await host.invoke("endue.system.restore", notice.action.args);
    expect(state()).toMatchObject({ volume: 50, muted: false, appearance: "light" });
    await expect(host.invoke("endue.system.restore", { result: {} })).rejects.toThrow(
      /nothing to put back/,
    );
  });

  it("every act goes to system.act in its group, naming the invocation it runs for", async () => {
    const { host, of, invokeAs } = await mount();
    const acts: Array<[string, string]> = [
      ["sleep-display", "display"],
      ["screenshot", "display"],
      ["record", "display"],
      ["lock", "session"],
      ["sleep", "power"],
      ["restart", "power"],
      ["shut-down", "power"],
      ["log-out", "session"],
    ];
    for (const [act, group] of acts) {
      const invocationId = await invokeAs("agent:eris", `endue.system.${act}`);
      expect(of("system.act").at(-1)?.params, act).toEqual({
        act,
        invocationId,
        scope: control([group]),
      });
    }
    await host.invoke("endue.system.screenshot", { to: "~/Desktop/now.png" });
    expect(of("system.act").at(-1)?.params).toMatchObject({
      act: "screenshot",
      to: "~/Desktop/now.png",
      scope: control(["display"]),
    });
  });

  it("a part of the screen goes to the clipboard, and a recording answers with its file", async () => {
    const { host, of } = await mount();
    const region = { x: -1200, y: 40, width: 300, height: 200 };
    await host.invoke("endue.system.screenshot", { region });
    const invocationId = expect.any(String);
    expect(of("system.act").at(-1)?.params).toEqual({
      act: "screenshot",
      invocationId,
      region,
      scope: control(["display"]),
    });
    const done = await host.invoke("endue.system.record", { seconds: 10, region });
    expect(of("system.act").at(-1)?.params).toEqual({
      act: "record",
      invocationId,
      region,
      seconds: 10,
      scope: control(["display"]),
    });
    expect(done).toMatchObject({ done: true, file: expect.stringMatching(/\.mov$/) });
    // No other act takes a part of the screen or a length.
    await host.invoke("endue.system.lock", { region, seconds: 3, to: "x" });
    const lock = { act: "lock", invocationId, scope: control(["session"]) };
    expect(of("system.act").at(-1)?.params).toEqual(lock);
  });
});
