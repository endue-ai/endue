// The Computer page (ADR 0123): what macOS allows (Accessibility, Screen Recording) with why and
// the bundle it asks about, Ask and Open System Settings, Stop and Resume, the apps Eris may
// operate, and what was done lately; off macOS it says computer use is not available. It reads the
// permissions again when it is seen and while one is missing, and says what the person does next.
import { describe, expect, it, vi } from "vitest";
import { POLL } from "../ui/page.js";
import { mount, partly, StubError, seen } from "./harness";
import { say } from "./say";

/** What computer.permissions.status answers, which a test changes, and how often it was read. */
function os(screenRecording = false) {
  const state = { accessibility: true, screenRecording, reads: 0 };
  const status = () => {
    state.reads += 1;
    return {
      accessibility: state.accessibility,
      screenRecording: state.screenRecording,
      bundleId: "ai.endue.desktop",
      stopped: false,
    };
  };
  return { state, handlers: { "computer.permissions.status": status } };
}

describe("the Computer page", () => {
  it("shows what the OS allows, why each is asked, and which app macOS asks about", async () => {
    const { last } = await mount();
    const shown = last();
    expect(shown.state).toBe("ready");
    expect(shown.permissions).toEqual([
      {
        id: "accessibility",
        label: say("perm.accessibility"),
        granted: true,
        why: say("why.accessibility"),
        note: "",
      },
      {
        id: "screen-recording",
        label: say("perm.screenRecording"),
        granted: false,
        why: say("why.screenRecording"),
        note: "",
      },
    ]);
    expect(shown.message).toBe(say("os.bundle", { bundle: "ai.endue.desktop" }));
    expect(shown.stopped).toBe(false);
  });

  it("asks macOS and opens System Settings for a permission", async () => {
    const { app, computer, said } = await mount();
    await app.page.ask("screen-recording");
    expect(said.at(-1)).toBe(say("done.asked"));
    await app.page.openSettings("screen-recording");
    expect(computer("computer.permissions.request")).toHaveLength(1);
    const see = { permission: "computer:see" };
    expect(computer("computer.permissions.request")[0]?.params).toEqual({
      permission: "screen-recording",
      scope: see,
    });
    expect(computer("computer.permissions.open")[0]?.params).toEqual({
      permission: "screen-recording",
      scope: see,
    });
    expect(said.at(-1)).toBe(say("done.settings"));
  });

  it("says computer use is not available off macOS", async () => {
    const unsupported = () => {
      throw new StubError("unsupported", "computer use is not available on linux yet");
    };
    const { last } = await mount({ handlers: { "computer.permissions.status": unsupported } });
    expect(last()).toMatchObject({
      state: "unsupported",
      message: say("os.unsupported"),
    });
  });

  it("stops and resumes", async () => {
    const { app, computer } = await mount();
    await app.page.stop();
    await app.page.resume();
    const control = { permission: "computer:control" };
    expect(computer("computer.stop").map((c) => c.params)).toEqual([
      { scope: control },
      { resume: true, scope: control },
    ]);
  });

  it("keeps the apps Eris may operate, each with its icon and name, refusing words that name none", async () => {
    const { app, host, last, said, computer } = await mount();
    await app.page.addApp("com.apple.Safari");
    await app.page.addApp("Safari app");
    expect(said.at(-1)).toBe(say("error.noApp", { app: "Safari app" }));
    await app.page.addApp("  ");
    expect(said.at(-1)).toBe(say("error.noWords"));
    expect(host.settings.apps).toEqual(["com.apple.Safari"]);
    await host.settle();
    const shown = last();
    expect(shown.apps).toEqual(["com.apple.Safari"]);
    expect(shown.icon("com.apple.Safari")).toEqual({
      src: "data:image/png;base64,icon-of-com.apple.Safari",
      name: "Safari",
      bundleId: "com.apple.Safari",
    });
    await app.page.removeApp("com.apple.Safari");
    expect(host.settings.apps).toEqual([]);
    // Each app is asked for once, however often the page draws.
    const asked = computer("computer.apps.icons").flatMap((c) => c.params.apps as string[]);
    expect(asked.filter((a) => a === "com.apple.Safari")).toHaveLength(1);
  });

  it("offers the apps running with no words, and the installed apps the words find", async () => {
    const installed = [
      { name: "Safari", bundleId: "com.apple.Safari", running: true },
      {
        name: "Safari Technology Preview",
        bundleId: "com.apple.SafariTechnologyPreview",
        running: false,
      },
    ];
    const handlers = partly({
      "computer.apps.installed": ({ name }: { name: string }) => ({
        apps: name === "saf" ? installed : [],
      }),
    });
    const { app, last } = await mount({ handlers, settings: { apps: ["com.apple.TextEdit"] } });
    await app.page.find("");
    // Running now, but neither one already chosen nor the desk.
    expect(last().offered).toEqual([
      { name: "Safari", bundleId: "com.apple.Safari", running: true },
    ]);
    await app.page.find("saf");
    expect(last().offered.map((a) => a.bundleId)).toEqual([
      "com.apple.Safari",
      "com.apple.SafariTechnologyPreview",
    ]);
    await app.page.addApp("com.apple.Safari");
    expect(last().offered.map((a) => a.bundleId)).toEqual(["com.apple.SafariTechnologyPreview"]);
    await app.page.find("nothing like it");
    expect(last()).toMatchObject({ words: "nothing like it", offered: [] });
    app.page.close();
    expect(last()).toMatchObject({ words: "", offered: [] });
  });

  it("drops the apps found for words typed before the last ones", async () => {
    let answer: (apps: unknown[]) => void = () => {};
    const handlers = partly({
      "computer.apps.installed": ({ name }: { name: string }) =>
        name === "s"
          ? new Promise((resolve) => {
              answer = (apps) => resolve({ apps });
            })
          : { apps: [{ name: "Safari", bundleId: "com.apple.Safari", running: true }] },
    });
    const { app, host, last } = await mount({ handlers });
    const slow = app.page.find("s");
    await host.settle();
    await app.page.find("sa");
    answer([{ name: "Slack", bundleId: "com.tinyspeck.slackmacgap", running: false }]);
    await slow;
    expect(last()).toMatchObject({ words: "sa", offered: [{ bundleId: "com.apple.Safari" }] });
  });

  it("lists what agents did lately", async () => {
    const { host, last } = await mount();
    const act = { caller: "endue.computer", agent: "eris", action: "type", app: "Notes" };
    host.emit({ event: "computer.activity", data: { ...act, state: "acting" } as never });
    host.emit({ event: "computer.activity", data: { ...act, state: "done" } as never });
    host.emit({ event: "computer.activity", data: { ...act, state: "failed" } as never });
    expect(last().recent.map((r) => [r.who, r.what, r.app, r.state])).toEqual([
      ["Eris", "type", "Notes", "failed"],
      ["Eris", "type", "Notes", "done"],
    ]);
  });

  it("reads the permissions again when the page gains focus", async () => {
    const { state, handlers } = os(true);
    const page = seen();
    const { host } = await mount({ handlers, presence: page.presence });
    const first = state.reads;
    page.focus();
    await host.settle();
    expect(state.reads).toBe(first + 1);
    page.hide();
    await host.settle();
    expect(state.reads).toBe(first + 1);
    page.show();
    await host.settle();
    expect(state.reads).toBe(first + 2);
  });

  it("polls while a permission is missing and stops once both are allowed or the page is hidden", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { state, handlers } = os(false);
      const page = seen();
      const { host, last } = await mount({ handlers, presence: page.presence });
      const tick = async (times: number) => {
        await vi.advanceTimersByTimeAsync(POLL * times);
        await host.settle();
      };
      const first = state.reads;
      await tick(1);
      expect(state.reads).toBe(first + 1);
      await tick(2);
      expect(state.reads).toBe(first + 3);
      page.hide();
      await tick(3);
      expect(state.reads).toBe(first + 3);
      page.show();
      await host.settle();
      expect(state.reads).toBe(first + 4);
      state.screenRecording = true;
      await tick(1);
      expect(state.reads).toBe(first + 5);
      expect(last().permissions.every((p) => p.granted)).toBe(true);
      await tick(3);
      expect(state.reads).toBe(first + 5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Screen Recording asked and still not allowed says it applies after a restart", async () => {
    const { state, handlers } = os(false);
    const { app, last } = await mount({ handlers });
    const note = (id: string) => last().permissions.find((p) => p.id === id)?.note;
    expect(note("screen-recording")).toBe("");
    await app.page.ask("screen-recording");
    expect(note("screen-recording")).toBe(say("perm.restart"));
    expect(note("accessibility")).toBe("");
    state.screenRecording = true;
    await app.page.refresh();
    expect(note("screen-recording")).toBe("");
  });

  it("Open System Settings for Screen Recording asks first when it never asked", async () => {
    const { app, calls } = await mount();
    await app.page.openSettings("screen-recording");
    await app.page.openSettings("screen-recording");
    await app.page.openSettings("accessibility");
    const asked = calls
      .filter((c) => /^computer\.permissions\.(request|open)$/.test(c.method))
      .map((c) => [c.method, c.params.permission]);
    expect(asked).toEqual([
      ["computer.permissions.request", "screen-recording"],
      ["computer.permissions.open", "screen-recording"],
      ["computer.permissions.open", "screen-recording"],
      ["computer.permissions.open", "accessibility"],
    ]);
    expect(calls.find((c) => c.method === "computer.permissions.request")?.params).toEqual({
      permission: "screen-recording",
      scope: { permission: "computer:see" },
    });
  });
});
