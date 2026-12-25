// The control she means is the one that is acted on (ADR 0897): a reference carries the name it had,
// and its place when nothing else tells it apart; a number leads to the control it was drawn on and
// to no other once a new picture is up; a click at a control's own place says what was there; and
// typing is meant for the field she pressed.
import { describe, expect, it } from "vitest";
import { createSeen } from "../ui/seen.js";
import { type Call, mount, partly, StubError } from "./harness";
import { thing } from "./told";

const FRAME = { x: 100, y: 200, width: 80, height: 24 };
const element = (more: Record<string, unknown> = {}) => ({
  path: [0, 1],
  role: "AXButton",
  title: "보내기",
  frame: FRAME,
  enabled: true,
  focused: false,
  actions: ["AXPress"],
  childCount: 0,
  ...more,
});
const row = (i: number, more = {}) =>
  element({
    path: [0, i],
    title: "Delete",
    frame: { ...FRAME, y: 200 + i * 40 },
    number: i + 1,
    ...more,
  });

describe("a reference", () => {
  it("carries the name it had, and its place only where nothing else tells it apart", () => {
    const seen = createSeen();
    const lone = element();
    const bare = element({ path: [0, 9], title: undefined, frame: { ...FRAME, x: 5 } });
    seen.keep(412, [lone, row(2), row(3), bare]);
    const ref = (path: number[]) => seen.ref({ element: { pid: 412, path, role: "AXButton" } });
    expect(ref([0, 1])).toEqual({ pid: 412, path: [0, 1], role: "AXButton", title: "보내기" });
    expect(ref([0, 2])).toMatchObject({ title: "Delete", frame: { ...FRAME, y: 280 } });
    expect(ref([0, 9])).toEqual({
      pid: 412,
      path: [0, 9],
      role: "AXButton",
      frame: { ...FRAME, x: 5 },
    });
    // One never told of, another app's, and a role she gives herself go as they came.
    expect(ref([4])).toEqual({ pid: 412, path: [4], role: "AXButton" });
    expect(seen.ref({ element: { pid: 9, path: [0, 1] } })).toEqual({ pid: 9, path: [0, 1] });
    expect(seen.ref({ element: { pid: 412, path: [0, 1], role: "AXLink" } })).toEqual({
      pid: 412,
      path: [0, 1],
      role: "AXLink",
    });
    expect(() => seen.ref({})).toThrow(/pid, path, role/);
  });

  it("is what it was when she was told of it last", () => {
    const seen = createSeen();
    seen.keep(412, [element()]);
    seen.keep(412, [element({ title: "전달" })]);
    expect(seen.ref({ element: { pid: 412, path: [0, 1] } })).toMatchObject({ title: "전달" });
    // The next request of the same asker still knows it.
    const after = createSeen(seen.state());
    expect(after.ref({ element: { pid: 412, path: [0, 1] } })).toMatchObject({ title: "전달" });
  });

  it("says whether a switch was on and a group open, as her own act left them", () => {
    const seen = createSeen();
    const wifi = element({ role: "AXCheckBox", title: "Wi-Fi", checked: "on" });
    const group = element({
      path: [2],
      role: "AXDisclosureTriangle",
      title: "더",
      expanded: false,
    });
    seen.keep(412, [wifi, group]);
    const ref = (path: number[]) => seen.ref({ element: { pid: 412, path } });
    expect(ref([0, 1])).toMatchObject({ title: "Wi-Fi", checked: "on" });
    expect(ref([2])).toMatchObject({ expanded: false });
    seen.pressed(ref([0, 1]), { ...wifi, checked: "off" });
    seen.became(ref([2]), { ...group, expanded: true });
    expect(ref([0, 1])).toMatchObject({ checked: "off" });
    expect(ref([2])).toMatchObject({ expanded: true });
    // Nobody told what it is now, or it says no more: what she knew stays, or nothing is said.
    seen.pressed(ref([0, 1]));
    expect(ref([0, 1])).toMatchObject({ checked: "off" });
    seen.became(ref([0, 1]), { ...wifi, checked: undefined });
    expect(ref([0, 1])).not.toHaveProperty("checked");
  });
});

describe("the numbers on a picture", () => {
  const area = { x: 0, y: 0, width: 1440, height: 900 };

  it("are drawn on what can be pressed there, 48 at most, and go on from the last picture's", () => {
    const seen = createSeen();
    const many = Array.from({ length: 60 }, (_, i) => row(i, { frame: { ...FRAME, y: i } }));
    const text = element({ path: [1], role: "AXStaticText", actions: [] });
    const below = row(70, { frame: { ...FRAME, y: 2000 } });
    const first = seen.number(412, [text, below, ...many], area);
    expect(first.marks).toHaveLength(48);
    expect(first.marks[0]).toEqual({ n: 1, frame: { ...FRAME, y: 0 } });
    expect(first.by.get("0/47")).toBe(48);
    seen.keep(412, many, true);
    expect(seen.ref({ n: 48 })).toMatchObject({ pid: 412, path: [0, 47], title: "Delete" });
    // The next picture's go on: 3 of the picture before leads nowhere now.
    const second = seen.number(412, many.slice(0, 2), area);
    expect(second.marks.map((m) => m.n)).toEqual([49, 50]);
    expect(() => seen.ref({ n: 3 })).toThrow(/no 3 in the last look/);
    // Two digits at most: past 99 they start again.
    expect(seen.number(412, many, area).marks[0]?.n).toBe(51);
    expect(seen.number(412, many, area).marks[0]?.n).toBe(1);
  });

  it("are three digits long for what is only in the list, which go on as well", () => {
    const seen = createSeen();
    const [near, far] = [row(0), row(1, { frame: { ...FRAME, y: 2000 } })];
    seen.keep(412, [near, far], true);
    // Without a picture nothing is drawn; with one, what lies outside it is still told of.
    const alone = seen.number(412, [near, far]);
    expect([alone.marks, [...alone.by.values()]]).toEqual([[], [100, 101]]);
    expect(seen.ref({ n: 101 })).toMatchObject({ path: [0, 1] });
    const both = seen.number(412, [near, far], area);
    expect([...both.by]).toEqual([
      ["0/0", 1],
      ["0/1", 102],
    ]);
    expect(both.marks).toEqual([{ n: 1, frame: near.frame }]);
    expect(() => seen.ref({ n: 100 })).toThrow(/no 100 in the last look/);
    // The next request's go on from there, and past 999 they start again.
    const after = createSeen(seen.state());
    const page = Array.from({ length: 300 }, (_, i) => row(i));
    expect([...after.number(412, page).by.values()].at(-1)).toBe(402);
    after.number(412, page);
    expect([...after.number(412, page).by.values()][0]).toBe(100);
  });
});

describe("in the tools", () => {
  const field = element({
    path: [0, 4],
    role: "AXTextField",
    title: "받는 사람",
    field: true,
    number: 2,
    frame: { ...FRAME, y: 300 },
  });
  const tree = (nodes: unknown[]) =>
    partly({ "computer.ax.tree": () => ({ pid: 412, nodes, truncated: false }) });
  const last = (calls: Call[]) => calls.at(-1)?.params;

  it("a number presses the control it was drawn on, by its name", async () => {
    const menued = row(0, { actions: ["AXPress", "AXShowMenu"] });
    const { host, computer } = await mount({ handlers: tree([menued, row(1), field]) });
    const looked = (await host.invoke("endue.computer.look", { screenshot: true })) as {
      elements: string[];
    };
    expect(looked.elements.map((e) => thing(e).n)).toEqual([1, 2, 3]);
    expect(last(computer("computer.screenshot"))?.marks).toEqual([
      { n: 1, frame: { ...FRAME, y: 200 } },
      { n: 2, frame: { ...FRAME, y: 240 } },
      { n: 3, frame: { ...FRAME, y: 300 } },
    ]);
    await host.invoke("endue.computer.click", { n: 2 });
    expect(last(computer("computer.ax.perform"))).toMatchObject({
      action: "press",
      element: { pid: 412, path: [0, 1], title: "Delete", frame: { ...FRAME, y: 240 } },
    });
    await expect(host.invoke("endue.computer.click", { n: 9 })).rejects.toThrow(/Look again/);
    // A right click on a control is its menu; one that needs the pointer goes to its middle.
    await host.invoke("endue.computer.click", { n: 1, button: "right" });
    expect(last(computer("computer.ax.perform"))).toMatchObject({ action: "show-menu" });
    await host.invoke("endue.computer.click", { n: 1, modifiers: ["command"], hold: 0.5 });
    expect(last(computer("computer.input.click"))).toMatchObject({
      x: 140,
      y: 212,
      modifiers: ["command"],
      hold: 0.5,
      seen: { role: "AXButton", title: "Delete" },
    });
    await host.invoke("endue.computer.control", { n: 3, action: "increment" });
    expect(last(computer("computer.ax.perform"))).toMatchObject({
      action: "increment",
      element: { path: [0, 4], title: "받는 사람" },
    });
  });

  it("what offers no press or no menu of its own is clicked where it is", async () => {
    // A row of the Finder's, and a button with no menu.
    const file = element({ path: [0, 6], role: "AXRow", title: "예산.xlsx", actions: [] });
    const { host, computer } = await mount({ handlers: tree([file, row(1), field]) });
    await host.invoke("endue.computer.look", {});
    const named = (path: number[]) => ({ element: { pid: 412, path } });
    await host.invoke("endue.computer.click", named(file.path));
    expect(last(computer("computer.input.click"))).toMatchObject({
      x: 140,
      y: 212,
      count: 1,
      seen: { role: "AXRow", title: "예산.xlsx" },
    });
    await host.invoke("endue.computer.click", { ...named([0, 1]), button: "right" });
    expect(last(computer("computer.input.click"))).toMatchObject({
      x: 140,
      y: 252,
      button: "right",
    });
    expect(computer("computer.ax.perform")).toHaveLength(0);
    // A field offers none either: the core puts the keys in it. So does one never told of.
    await host.invoke("endue.computer.click", named(field.path));
    await host.invoke("endue.computer.click", named([7]));
    expect(computer("computer.ax.perform")).toHaveLength(2);
  });

  it("a click at a control's own place says what was there, one read off the picture does not", async () => {
    const { host, computer } = await mount({ handlers: tree([element()]) });
    const looked = (await host.invoke("endue.computer.look", {})) as { elements: string[] };
    await host.invoke("endue.computer.click", { ...thing(looked.elements[0]).at });
    expect(last(computer("computer.input.click"))?.seen).toEqual({
      role: "AXButton",
      title: "보내기",
    });
    await host.invoke("endue.computer.click", { x: 800, y: 800 });
    expect(last(computer("computer.input.click"))).not.toHaveProperty("seen");
  });

  it("switches a switch twice, as it is by then", async () => {
    let on = true;
    const wifi = () =>
      element({ role: "AXCheckBox", title: "Wi-Fi", number: 1, checked: on ? "on" : "off" });
    const pressed: unknown[] = [];
    const { host } = await mount({
      handlers: {
        ...tree([wifi()]),
        "computer.ax.perform": (p) => {
          const { checked } = p.element as { checked?: string };
          pressed.push(checked);
          on = !on;
          return { summary: "AXPress", events: 1, element: wifi() };
        },
      },
    });
    await host.invoke("endue.computer.look", {});
    await host.invoke("endue.computer.click", { n: 100 });
    await host.invoke("endue.computer.click", { n: 100 });
    await host.invoke("endue.computer.control", { n: 100, action: "press" });
    expect(pressed).toEqual(["on", "off", "on"]);
  });

  it("a place on a window's own picture is one in that window", async () => {
    const bounds = { x: 0, y: 0, width: 700, height: 800 };
    const behind = { id: 22, pid: 530, app: "TextEdit", bounds, layer: 0, onScreen: true };
    const windows = () => ({
      displays: [
        { id: 1, bounds: { ...bounds, width: 1440 }, scale: 2, main: true, builtin: true },
      ],
      windows: [behind],
    });
    const { host, computer } = await mount({
      handlers: { ...tree([element()]), "computer.windows": windows },
    });
    await host.invoke("endue.computer.look", { app: "TextEdit" });
    await host.invoke("endue.computer.click", { x: 800, y: 800 });
    expect(last(computer("computer.input.click"))?.seen).toEqual({ window: 22 });
    const { elements } = (await host.invoke("endue.computer.look", { app: "TextEdit" })) as {
      elements: string[];
    };
    await host.invoke("endue.computer.click", { ...thing(elements[0]).at });
    expect(last(computer("computer.input.click"))?.seen).toEqual({
      role: "AXButton",
      title: "보내기",
      window: 22,
    });
  });

  it("is refused once where another control answers there, and believed once she looked again", async () => {
    let refuse = true;
    const { host, computer } = await mount({
      handlers: {
        ...tree([element()]),
        "computer.input.click": (p) => {
          if (p.seen && refuse) throw new StubError("not_found", "a link is there now; look again");
          return { summary: "click", events: 3 };
        },
      },
    });
    const click = () => host.invoke("endue.computer.click", { x: 97.2, y: 235.6 });
    await host.invoke("endue.computer.look", {});
    await expect(click()).rejects.toThrow(/look again/);
    await host.invoke("endue.computer.look", {});
    await expect(click()).resolves.toMatchObject({ summary: "click" });
    refuse = false;
    expect(computer("computer.input.click")).toEqual([]);
  });

  it("types into the field she pressed, and into whatever has the keys once she looked", async () => {
    const { host, computer } = await mount({ handlers: tree([row(0), field]) });
    const type = async () => {
      await host.invoke("endue.computer.type", { text: "지민" });
      return last(computer("computer.input.type"));
    };
    await host.invoke("endue.computer.look", {});
    expect(await type()).not.toHaveProperty("seen");
    await host.invoke("endue.computer.click", { n: 101 });
    expect(await type()).toMatchObject({ seen: { role: "AXTextField", title: "받는 사람" } });
    // A button is no field: what it opened has the keys.
    await host.invoke("endue.computer.click", { n: 100 });
    expect(await type()).not.toHaveProperty("seen");
    await host.invoke("endue.computer.click", { n: 101 });
    await host.invoke("endue.computer.look", {});
    expect(await type()).not.toHaveProperty("seen");
    await host.invoke("endue.computer.type", { text: "x", paste: true });
    expect(last(computer("computer.input.type"))).toMatchObject({ text: "x", paste: true });
  });

  it("drags between controls and through places", async () => {
    const { host, computer } = await mount({ handlers: tree([row(0), row(1)]) });
    await host.invoke("endue.computer.look", {});
    await host.invoke("endue.computer.drag", {
      from: { n: 100 },
      to: { n: 101 },
      through: [{ x: 500, y: 500 }],
      modifiers: ["option"],
      hold: 1,
    });
    expect(last(computer("computer.input.drag"))).toEqual({
      from: { x: 140, y: 212 },
      to: { x: 140, y: 252 },
      through: [{ x: 720, y: 450 }],
      modifiers: ["option"],
      hold: 1,
      seen: { role: "AXButton", title: "Delete" },
      scope: { permission: "computer:control" },
    });
  });
});
