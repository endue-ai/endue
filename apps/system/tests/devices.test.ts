// @vitest-environment jsdom
// #1324 (ADR 0660): the sound output, the input source and what is playing. Picking an output or an
// input source is a change in its group (sound, appearance) with an Undo; a media key acts on
// whatever app plays, never names an invocation, and an agent's is told with the key that takes it
// back; what the system has no way for answers its pane and opens nothing. The page shows both
// lists and its controls run the same commands, as the person. The microphone and how loud it hears
// (ADR 0931) are changes in the sound group too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createView, label } from "../ui/view.js";
import { mount } from "./harness";
import { say } from "./say";

const control = (groups: string[]) => ({ permission: "system:control", groups });
const KOREAN = "com.apple.inputmethod.Korean.2SetKorean";

describe("the output, the input source and the media keys", () => {
  it("picks an output and an input source in their groups, and an agent's has an Undo", async () => {
    const { host, of, invokeAs, state } = await mount();
    await invokeAs("agent:eris", "endue.system.output", { id: "AirPods-UID" });
    expect(of("system.set").at(-1)?.params).toEqual({
      output: "AirPods-UID",
      scope: control(["sound"]),
    });
    const notice = of("ui.notify").at(-1)?.params as {
      title: string;
      action: { command: string; args: unknown };
    };
    expect(notice.title).toBe("Eris moved the sound to AirPods");
    expect(notice.action.command).toBe("endue.system.restore");

    await invokeAs("agent:eris", "endue.system.input-source", { id: KOREAN });
    expect(of("system.set").at(-1)?.params).toEqual({
      inputSource: KOREAN,
      scope: control(["appearance"]),
    });
    expect(of("ui.notify").at(-1)?.params.title).toBe("Eris switched typing to 2-Set Korean");

    // Undo puts back the output the change moved, and nothing it did not.
    await host.invoke("endue.system.restore", notice.action.args as Record<string, unknown>);
    expect(of("system.set").at(-1)?.params).toMatchObject({ output: "BuiltInSpeakerDevice" });
    expect(of("system.set").at(-1)?.params).not.toHaveProperty("inputSource");
    expect(state().outputs?.current).toBe("BuiltInSpeakerDevice");
    await expect(host.invoke("endue.system.output", {})).rejects.toThrow(/id/);
  });

  it("picks a microphone and how loud it hears, and Undo puts back only what moved", async () => {
    const { host, of, invokeAs, state } = await mount();
    const airpods = "AirPods-UID:input";
    const told = () => of("ui.notify").at(-1)?.params as { title: string; action: { args: never } };
    await invokeAs("agent:eris", "endue.system.microphone", { id: airpods });
    expect(of("system.set").at(-1)?.params).toEqual({
      microphone: airpods,
      scope: control(["sound"]),
    });
    expect(told().title).toBe("Eris switched the microphone to AirPods");
    const picked = told().action.args;
    await invokeAs("agent:eris", "endue.system.mic-volume", { change: -30 });
    expect(of("system.set").at(-1)?.params).toEqual({ inputVolume: 45, scope: control(["sound"]) });
    expect(told().title).toBe("Eris set the microphone's volume to 45");
    const quieter = told().action.args;
    await invokeAs("agent:eris", "endue.system.mic-volume", { change: -100 });
    expect(state().inputVolume).toBe(0);
    expect(told().title).toBe("Eris turned the microphone all the way down");

    await host.invoke("endue.system.restore", quieter);
    expect(of("system.set").at(-1)?.params).toMatchObject({ inputVolume: 75 });
    expect(of("system.set").at(-1)?.params).not.toHaveProperty("microphone");
    await host.invoke("endue.system.restore", picked);
    expect(of("system.set").at(-1)?.params).toMatchObject({
      microphone: "BuiltInMicrophoneDevice",
    });
    expect(of("system.set").at(-1)?.params).not.toHaveProperty("inputVolume");
    // The person's own change says nothing, and a level stays within what the system takes.
    const notices = of("ui.notify").length;
    await host.invoke("endue.system.mic-volume", { change: 60 });
    expect(state().inputVolume).toBe(100);
    expect(of("ui.notify")).toHaveLength(notices);
  });

  it("a microphone the system cannot pick or that has no level answers the sound pane", async () => {
    const pane = { unsupported: true, pane: "sound" };
    const { host, app, of, state } = await mount(["microphone", "inputVolume"]);
    expect(await host.invoke("endue.system.microphone", { id: "AirPods-UID:input" })).toEqual(pane);
    expect(await host.invoke("endue.system.mic-volume", { level: 10 })).toEqual(pane);
    delete state().inputVolume;
    const asked = of("system.set").length;
    expect(await host.invoke("endue.system.mic-volume", { change: 10 })).toEqual(pane);
    expect(of("system.set")).toHaveLength(asked);
    await app.page.run("mic-volume", { level: 10 });
    expect(of("system.act").at(-1)?.params).toMatchObject({ act: "open-settings", pane: "sound" });
  });

  it("presses a media key on whatever plays, and an agent's notice takes it back", async () => {
    const { host, of, invokeAs } = await mount();
    for (const key of ["play-pause", "next", "previous"]) {
      expect(await host.invoke(`endue.system.${key}`)).toEqual({ done: true });
      expect(of("system.act").at(-1)?.params).toEqual({ act: key, scope: control(["sound"]) });
    }
    expect(of("ui.notify")).toEqual([]);
    await invokeAs("agent:eris", "endue.system.next");
    expect(of("system.act").at(-1)?.params).toEqual({ act: "next", scope: control(["sound"]) });
    const notice = of("ui.notify").at(-1)?.params as {
      title: string;
      action: { command: string };
    };
    expect(notice.title).toBe("Eris skipped to the next track");
    expect(notice.action.command).toBe("endue.system.previous");
    await invokeAs("agent:eris", "endue.system.play-pause");
    expect(of("ui.notify").at(-1)?.params.action).toMatchObject({
      command: "endue.system.play-pause",
    });
  });

  it("what the system has no way for answers its pane and opens nothing", async () => {
    const { host, of } = await mount(["output", "inputSource", "play-pause"]);
    expect(await host.invoke("endue.system.output", { id: "AirPods-UID" })).toEqual({
      unsupported: true,
      pane: "sound",
    });
    expect(await host.invoke("endue.system.input-source", { id: KOREAN })).toEqual({
      unsupported: true,
      pane: "keyboard",
    });
    expect(await host.invoke("endue.system.play-pause")).toEqual({
      unsupported: true,
      pane: "sound",
    });
    const panes = {
      "keyboard-backlight": [{ level: 40 }, "keyboard"],
      "night-shift": [{ on: true }, "displays"],
      "true-tone": [{ on: false }, "displays"],
      "low-power": [{ on: true }, "battery"],
    } as const;
    const before = of("system.act").length;
    for (const [name, [args, pane]] of Object.entries(panes))
      expect(await host.invoke(`endue.system.${name}`, args)).toEqual({ unsupported: true, pane });
    expect(of("system.act").length).toBe(before);
    expect(of("system.set").length).toBe(2);

    for (const pane of ["sound", "keyboard", "battery"]) {
      await host.invoke("endue.system.open-settings", { pane });
      expect(of("system.act").at(-1)?.params).toMatchObject({ act: "open-settings", pane });
    }
    expect(of("system.act").at(-1)?.params.scope).toEqual(control(["power"]));
  });

  it("the person's own pick on the page opens the pane where the system has no way", async () => {
    const { app, of } = await mount(["output"]);
    await app.page.run("output", { id: "AirPods-UID" });
    expect(of("system.act").at(-1)?.params).toMatchObject({ act: "open-settings", pane: "sound" });
    await app.page.run("play-pause");
    expect(of("system.act").at(-1)?.params).toEqual({
      act: "play-pause",
      scope: control(["sound"]),
    });
    expect(of("ui.notify")).toEqual([]);
  });
});

describe("the page", () => {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

  it("shows the outputs and the input sources, and its controls run the commands", async () => {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
    const ran: Array<[string, unknown]> = [];
    label(document, say);
    const view = createView(document, (name, args) => void ran.push([name, args]), say);
    const get = (id: string) => document.getElementById(id) as HTMLSelectElement;
    expect(get("output").disabled).toBe(true);

    const { shown } = await mount();
    view.show(shown[0] ?? { volume: 0, muted: false, appearance: "light" });
    expect([...get("output").options].map((o) => o.textContent)).toEqual([
      "MacBook Pro Speakers",
      "AirPods",
    ]);
    expect(get("output").value).toBe("BuiltInSpeakerDevice");
    expect(get("microphone").value).toBe("BuiltInMicrophoneDevice");
    expect(get("mic-volume").value).toBe("75");
    expect(get("mic-volume-value").textContent).toBe("75");
    expect(get("mic-volume").disabled).toBe(false);
    expect(get("input-source").value).toBe("com.apple.keylayout.ABC");
    expect(get("input-source").disabled).toBe(false);

    get("output").value = "AirPods-UID";
    get("output").dispatchEvent(new Event("change"));
    get("microphone").value = "AirPods-UID:input";
    get("microphone").dispatchEvent(new Event("change"));
    get("mic-volume").value = "30";
    get("mic-volume").dispatchEvent(new Event("input"));
    expect(get("mic-volume-value").textContent).toBe("30");
    get("mic-volume").dispatchEvent(new Event("change"));
    get("input-source").value = KOREAN;
    get("input-source").dispatchEvent(new Event("change"));
    for (const key of ["previous", "play-pause", "next"])
      document.querySelector<HTMLButtonElement>(`[data-media="${key}"]`)?.click();
    for (const pane of ["sound", "keyboard", "battery"])
      document.querySelector<HTMLButtonElement>(`[data-pane="${pane}"]`)?.click();
    expect(ran).toEqual([
      ["output", { id: "AirPods-UID" }],
      ["microphone", { id: "AirPods-UID:input" }],
      ["mic-volume", { level: 30 }],
      ["input-source", { id: KOREAN }],
      ["previous", undefined],
      ["play-pause", undefined],
      ["next", undefined],
      ["open-settings", { pane: "sound" }],
      ["open-settings", { pane: "keyboard" }],
      ["open-settings", { pane: "battery" }],
    ]);
    expect(document.querySelector('[data-media="play-pause"]')?.textContent).toBe("Play or pause");

    // No microphone, or one with no level of its own: nothing to pick or to move.
    view.show({ volume: 0, muted: false, appearance: "light" });
    expect(get("microphone").disabled && get("mic-volume").disabled).toBe(true);
    expect(get("microphone").options).toHaveLength(0);
    expect(get("mic-volume-value").textContent).toBe("");
  });
});
