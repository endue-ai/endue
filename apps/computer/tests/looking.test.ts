// What a look shows (ADR 0898, ADR 0900): the display the app's window is on, the one she names, or
// one window alone; a part of it close up; and the state of each control without what a field holds.
import { describe, expect, it } from "vitest";
import { desk, LEFT, MAIN, two } from "./displays";
import { mount, part, StubError } from "./harness";

const picture = (bounds: object) => (p: Record<string, unknown>) => ({
  image: "iVBORw0KGgo=",
  mediaType: "image/png",
  width: 1280,
  height: 720,
  scale: 0.6,
  bounds: p.crop ?? bounds,
});
const status = (more: object) => () => ({
  accessibility: true,
  screenRecording: true,
  bundleId: "ai.endue.desktop",
  stopped: false,
  ...more,
});

describe("what she is shown", () => {
  it("is told to the core as her request's own, so an act on what changed is stopped", async () => {
    const { invokeAs, computer } = await mount();
    const as = (tool: string, args = {}) =>
      invokeAs("agent:eris", `endue.computer.${tool}`, args) as Promise<string>;
    const told = (method: string) => computer(method).at(-1)?.params.invocationId;
    const look = await as("look");
    expect(told("computer.screenshot")).toBe(look);
    expect(told("computer.ax.tree")).toBe(look);
    // Where a window is, to choose the picture by, is nothing she is told of.
    expect(told("computer.windows")).toBeUndefined();
    expect(await as("windows")).toBe(told("computer.windows"));
    expect(await as("read")).toBe(told("computer.screen.text"));
    expect(await as("find", { title: "Send" })).toBe(told("computer.ax.find"));
    expect(await as("zoom", part(0, 0, 720, 450))).toBe(told("computer.screenshot"));
  });
});

describe("look", () => {
  it("pictures the display the front app's window is on, or the one she names", async () => {
    const { run, call } = await desk({ ...two, "computer.screenshot": picture(LEFT) });
    const looked = await run("look");
    expect(call("computer.screenshot")).toMatchObject({ target: { display: 2 } });
    expect(looked.screen).toMatchObject({ picture: 1, display: 2, displays: [1, 2] });
    // A place on it is a place on that display, whose points are left of the main one's.
    await run("click", { x: 500, y: 500 });
    expect(call("computer.input.click")).toMatchObject({ x: -960, y: 540 });
    await run("look", { display: 1 });
    expect(call("computer.screenshot")).not.toHaveProperty("target");
    await expect(run("look", { display: 9 })).rejects.toThrow(/no display 9.*1, 2/);
  });

  it("pictures an app behind through its own window, and any app so once a list is in force", async () => {
    const alone = await desk(two);
    const looked = await alone.run("look", { app: "TextEdit" });
    expect(alone.call("computer.screenshot")).toMatchObject({ target: { window: 22 } });
    expect(alone.call("computer.ax.tree")).toMatchObject({ root: { pid: 530, path: [0] } });
    expect(looked).toMatchObject({ behind: true, screen: { window: 22 } });
    const listed = await desk(two, { apps: ["com.apple.Safari"] });
    await listed.run("look");
    expect(listed.call("computer.screenshot")).toMatchObject({ target: { window: 21 } });
  });

  it("begins with what it showed in a line, which is what stays of it", async () => {
    const { run } = await desk(two);
    const looked = await run("look");
    expect(Object.keys(looked)[0]).toBe("about");
    expect(looked.about).toBe('picture 1, Safari "Start Page": Send');
    const words = await run("look", { screenshot: false });
    expect(words.about).toBe('picture 2, Safari "Start Page": Send');
    const press = (i: number, title: string) => ({
      path: [i],
      role: "AXButton",
      title,
      enabled: true,
      focused: false,
      actions: ["AXPress"],
    });
    // Many controls, some alike, and names as long as a page's.
    const nodes = Array.from({ length: 40 }, (_, i) => press(i, `${"긴 이름 ".repeat(9)}${i % 5}`));
    const crowded = await desk({
      "computer.ax.tree": () => ({ pid: 412, nodes, truncated: false }),
    });
    const { about } = await crowded.run("look");
    expect([...String(about)]).toHaveLength(160);
    // Nothing to name: the line still says which picture it was.
    const bare = await desk({
      "computer.ax.tree": () => ({ pid: 412, nodes: [], truncated: false }),
    });
    expect((await bare.run("look")).about).toBe("picture 1");
  });

  it("shows only the window the person chose, whatever she asks for", async () => {
    const only = { id: 22, app: "TextEdit", bounds: MAIN, onScreen: true };
    const { run, call } = await desk({
      ...two,
      "computer.permissions.status": status({ only }),
    });
    for (const args of [{}, { display: 2 }, { app: "Safari" }]) {
      await run("look", args);
      expect(call("computer.screenshot")).toMatchObject({ target: { window: 22 } });
    }
    const { windows } = (await run("windows")) as unknown as { windows: Array<{ window: number }> };
    expect(windows.map((w) => w.window)).toEqual([22]);
  });

  it("still pictures the main display where no window can be listed", async () => {
    const refuse = () => {
      throw new StubError("unsupported", "no window list here");
    };
    const { run, call } = await desk({ "computer.windows": refuse });
    const looked = await run("look");
    expect(call("computer.screenshot")).not.toHaveProperty("target");
    expect(looked.screen).toMatchObject({ picture: 1, width: 1280 });
    expect(looked.elements[1]).toBe("Button @97,236: Send");
  });

  it("goes by the picture where no app tells its controls", async () => {
    const refuse = (code: ConstructorParameters<typeof StubError>[0], words: string) => () => {
      throw new StubError(code, words);
    };
    const silent = { "computer.ax.tree": refuse("unsupported", "no app tells its controls here") };
    const { run, call } = await desk({
      ...two,
      ...silent,
      "computer.screenshot": picture(LEFT),
    });
    const looked = await run("look");
    expect(looked).toMatchObject({
      about: "picture 1, Safari",
      app: { name: "Safari", pid: 412 },
      elements: [],
      note: expect.stringContaining("go by the picture"),
      image: "iVBORw0KGgo=",
    });
    // A place on it can be pressed; without a picture there is nothing to go by.
    await run("click", { x: 500, y: 500 });
    expect(call("computer.input.click")).toMatchObject({ x: -960, y: 540 });
    await expect(run("look", { screenshot: false })).rejects.toThrow(/tells its controls/);
    // A grant that is missing is for the person to give, not to work round.
    const missing = refuse("permission_denied", "Accessibility is not granted");
    const { run: kept } = await desk({ "computer.ax.tree": missing });
    await expect(kept("look")).rejects.toThrow(/Computer page/);
  });

  it("tells what a control is in, and of a field only how much it holds", async () => {
    const at = { x: 10, y: 10, width: 20, height: 20 };
    const node = (i: number, role: string, more: object) => ({
      path: [i],
      role,
      frame: at,
      enabled: true,
      focused: false,
      actions: [],
      ...more,
    });
    const nodes = [
      node(0, "AXCheckBox", { title: "Wi-Fi", value: "1", checked: "on" }),
      node(1, "AXCheckBox", { title: "Some", value: "2", checked: "mixed" }),
      node(2, "AXRow", { title: "받은 편지함", selected: true, expanded: false }),
      node(3, "AXTextField", { title: "Password hint", value: "지민의 생일", field: true }),
      node(4, "AXTextField", { placeholder: "검색", value: "", field: true, focused: true }),
      node(5, "AXSlider", { title: "Volume", value: "0.5" }),
      node(6, "AXTextArea", { value: "a secret draft", field: true, enabled: false }),
    ];
    const { run } = await desk({
      "computer.ax.tree": () => ({ pid: 412, nodes, truncated: false }),
    });
    const { elements } = await run("look");
    expect(elements).toEqual([
      "CheckBox checked @14,22: Wi-Fi",
      "CheckBox partly checked @14,22: Some",
      "Row selected closed @14,22: 받은 편지함",
      "TextField filled 6 @14,22: Password hint",
      "TextField empty focused @14,22: 검색",
      "Slider @14,22: Volume · value 0.5",
      "TextArea filled 14 disabled @14,22",
    ]);
    expect(JSON.stringify(elements)).not.toMatch(/생일|secret/);
  });
});

describe("zoom", () => {
  it("shows a part of the newest picture close up, which places are on from then", async () => {
    const { run, call } = await desk({ ...two, "computer.screenshot": picture(LEFT) });
    await run("look");
    const close = await run("zoom", { x: 500, y: 500, width: 100, height: 100 });
    expect(call("computer.screenshot")).toMatchObject({
      target: { display: 2 },
      crop: { x: -960, y: 540, width: 192, height: 108 },
      // Large enough for small print, and no more of what she may keep of a request.
      maxWidth: 768,
      maxHeight: 432,
    });
    expect(close.screen.picture).toBe(2);
    expect(close.note).toMatch(/picture: 1/);
    await run("click", { x: 0, y: 500 });
    expect(call("computer.input.click")).toMatchObject({ x: -960, y: 594 });
    await run("click", { x: 0, y: 500, picture: 1 });
    expect(call("computer.input.click")).toMatchObject({ x: -1920, y: 540 });
  });

  it("goes round a control, with the ones near it by name", async () => {
    const { run, call } = await desk({ "computer.screenshot": picture(MAIN) });
    await run("look");
    const close = await run("zoom", {
      element: { pid: 412, path: [0, 0], role: "AXButton" },
    });
    expect(call("computer.screenshot")).toMatchObject({
      crop: { x: 60, y: 162, width: 160, height: 100 },
    });
    expect(close.elements).toEqual([expect.objectContaining({ label: "Send" })]);
    expect(close.about).toBe("picture 2, a close-up of picture 1: Send");
    // The same part in points, to copy or record it (ADR 0900).
    expect(close.screen.area).toEqual({ x: 60, y: 162, width: 160, height: 100 });
  });

  it("of half the screen is as large as a look", async () => {
    const { run, call } = await desk({ "computer.screenshot": picture(MAIN) });
    await run("look");
    await run("zoom", { x: 0, y: 0, width: 500, height: 500 });
    expect(call("computer.screenshot")).toMatchObject({ maxWidth: 1280, maxHeight: 800 });
  });

  it("stops after three in a row, until she acts or a minute went by", async () => {
    const { run } = await desk({ "computer.screenshot": picture(MAIN) });
    await run("look");
    const zoom = () => run("zoom", { x: 0, y: 0, width: 500, height: 500, picture: 1 });
    for (let i = 0; i < 3; i += 1) await zoom();
    await expect(zoom()).rejects.toThrow(/3 close-ups in a row/);
    await run("click", { x: 10, y: 10 });
    await expect(zoom()).resolves.toBeDefined();
  });

  it("asks for a part with an area, on a picture she was shown", async () => {
    const { run } = await desk({});
    await run("look");
    await expect(run("zoom", { x: 0, y: 0, width: 0, height: 5 })).rejects.toThrow(/area/);
    await expect(run("zoom", {})).rejects.toThrow(/0 to 1000/);
    await expect(run("zoom", { x: 0, y: 0, width: 5, height: 5, picture: 40 })).rejects.toThrow(
      /Look again/,
    );
  });
});
