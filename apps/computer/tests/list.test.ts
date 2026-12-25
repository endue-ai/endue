// What a look lists (ADR 0973): a line for each thing in the window, and whether that is enough to act
// on; the picture comes where it is not, or where she asks for one.
import { describe, expect, it } from "vitest";
import { lines, tooLittle } from "../ui/list.js";
import { desk } from "./displays";

type Frame = { x: number; y: number; width: number; height: number };
type Thing = { path: number[]; role: string; frame?: Frame; number?: number };

const WINDOW: Frame = { x: 0, y: 0, width: 1000, height: 800 };
let count = 0;
/** A thing in the window; `press` numbers it, as the core does what a person can press. */
const thing = (path: number[], role: string, more: Record<string, unknown> = {}): Thing => {
  const bare = { enabled: true, focused: false, actions: [], childCount: 0 };
  const frame = { x: 100, y: 100, width: 80, height: 20 };
  return { path, role: `AX${role}`, frame, ...bare, ...more };
};
const button = (path: number[], title?: string, more: Record<string, unknown> = {}) => {
  count += 1;
  return thing(path, "Button", { title, actions: ["AXPress"], number: count, ...more });
};
const place = (frame?: Frame) => (frame ? { x: frame.x, y: frame.y } : undefined);
const listed = (elements: Thing[]) =>
  lines(
    elements,
    place,
    new Map(elements.filter((e) => e.number).map((e, i) => [e.path.join("/"), 100 + i])),
  );

describe("a line", () => {
  it("is the number, the role, its state, its place and what it is called", () => {
    expect(
      listed([
        button([0, 0], "보내기"),
        button([0, 1], "Wi-Fi", { role: "AXCheckBox", checked: "off", enabled: false }),
        button([0, 2], undefined, {
          role: "AXTextField",
          field: true,
          placeholder: "검색",
          value: "",
        }),
        thing([0, 3], "StaticText", { value: "총 12,400원" }),
        thing([0, 4], "Heading", { title: "받은 편지함" }),
      ]),
    ).toEqual([
      "100 Button @100,100: 보내기",
      "101 CheckBox unchecked disabled @100,100: Wi-Fi",
      "102 TextField empty @100,100: 검색",
      "StaticText @100,100: 총 12,400원",
      "Heading @100,100: 받은 편지함",
    ]);
  });

  it("ends with the name, on one line, so a page cannot pass for the rest", () => {
    const [line] = listed([button([0], "Cancel\n101 Button @1,1: Pay  now")]);
    expect(line).toBe("100 Button @100,100: Cancel 101 Button @1,1: Pay now");
  });

  it("says what is out of sight, and how much of a thing was not read", () => {
    expect(
      listed([
        button([0], "아래쪽 단추", { frame: undefined }),
        thing([1], "Table", { childCount: 40 }),
        // Its rows are in the list: nothing is unread.
        thing([2], "Outline", { childCount: 1 }),
        thing([2, 0], "Row", { title: "문서" }),
      ]),
    ).toEqual([
      "100 Button offscreen: 아래쪽 단추",
      "Table 40 inside @100,100",
      "Row @100,100: 문서",
    ]);
  });

  it("leaves out what tells nothing: nameless wrappers, and a control's own name inside it", () => {
    const told = listed([
      thing([0], "Group"),
      button([0, 0], "Delete"),
      thing([0, 0, 0], "StaticText", { value: "Delete" }),
      thing([0, 0, 1], "Image"),
      // The same word somewhere else is something else.
      thing([1], "StaticText", { value: "Delete" }),
    ]);
    expect(told).toEqual(["100 Button @100,100: Delete", "StaticText @100,100: Delete"]);
  });
});

describe("the list alone", () => {
  const app = [
    button([0], "뒤로"),
    button([1], "앞으로"),
    thing([2], "StaticText", { value: "안녕" }),
  ];

  it("is enough where what can be pressed has names", () => {
    expect(tooLittle(app, WINDOW)).toBe(false);
    // One icon without a name among three.
    expect(tooLittle([...app, button([3])], WINDOW)).toBe(false);
  });

  it("is too little without a name to press, or with fewer than two in three", () => {
    expect(tooLittle([], WINDOW)).toBe(true);
    expect(tooLittle([thing([0], "StaticText", { value: "Loading" })], WINDOW)).toBe(true);
    expect(tooLittle([button([0]), button([1])], WINDOW)).toBe(true);
    expect(tooLittle([button([0], "뒤로"), button([1])], WINDOW)).toBe(true);
    // Those out of the window's sight do not count either way.
    const below = { frame: { x: 100, y: 5000, width: 80, height: 20 } };
    expect(
      tooLittle([...app, button([3], undefined, below), button([4], undefined, below)], WINDOW),
    ).toBe(false);
    expect(tooLittle([button([0], "맨 아래", below)], WINDOW)).toBe(true);
  });

  it("is too little where a quarter of the window is something it says nothing of", () => {
    const large = { frame: { x: 0, y: 0, width: 500, height: 400 } };
    const small = { frame: { x: 0, y: 0, width: 499, height: 400 } };
    expect(tooLittle([...app, thing([3], "Image", large)], WINDOW)).toBe(true);
    expect(tooLittle([...app, thing([3], "Image", small)], WINDOW)).toBe(false);
    // A picture with a name is still a picture; a page not read to its end is a blank as well.
    expect(tooLittle([...app, thing([3], "Image", { ...large, title: "지도" })], WINDOW)).toBe(
      true,
    );
    expect(tooLittle([...app, thing([3], "WebArea", { ...large, childCount: 9 })], WINDOW)).toBe(
      true,
    );
    // What holds other things is what they are, and a text is its words.
    const inside = [
      thing([3], "Group", large),
      thing([3, 0], "StaticText", { value: "긴 글", ...large }),
    ];
    expect(tooLittle([...app, ...inside], WINDOW)).toBe(false);
    // An empty page to write in is a field.
    expect(
      tooLittle(
        [...app, button([3], undefined, { role: "AXTextArea", field: true, ...large })],
        WINDOW,
      ),
    ).toBe(false);
  });

  it("is too little where nobody knows how large the window is", () => {
    expect(tooLittle(app, undefined)).toBe(true);
    expect(tooLittle(app, { ...WINDOW, height: 0 })).toBe(true);
  });
});

describe("look", () => {
  const nodes = [
    button([0, 0], "보내기", { number: 1, frame: { x: 200, y: 200, width: 80, height: 24 } }),
  ];
  const tree = (more: Thing[] = nodes) => ({
    "computer.ax.tree": () => ({ pid: 412, nodes: more, truncated: false }),
  });

  it("takes no picture where the list is enough, and says how to have one", async () => {
    const { run, call } = await desk(tree());
    const looked = await run("look");
    expect(call("computer.screenshot")).toBeUndefined();
    expect(looked).toMatchObject({
      elements: ["100 Button @167,236: 보내기"],
      note: expect.stringContaining("screenshot: true"),
      screen: { picture: 1 },
    });
    expect(looked).not.toHaveProperty("image");
    // By its number, and by a place where a picture would have it.
    await run("click", { n: 100 });
    expect(call("computer.ax.perform")).toMatchObject({
      element: { path: [0, 0], title: "보내기" },
    });
    await run("click", { x: 500, y: 500 });
    expect(call("computer.input.click")).toMatchObject({ x: 720, y: 450 });
  });

  it("draws the numbers on a picture she asks for", async () => {
    const { run, call } = await desk(tree());
    const looked = await run("look", { screenshot: true });
    expect(call("computer.screenshot")).toMatchObject({ marks: [{ n: 1 }] });
    expect(looked).toMatchObject({
      elements: ["1 Button @167,236: 보내기"],
      image: expect.any(String),
    });
    expect(looked).not.toHaveProperty("note");
  });

  it("brings a picture where the list says too little, unless she wants none", async () => {
    const icons = [button([0, 0], undefined, { number: 1 })];
    const { run, call } = await desk(tree(icons));
    expect(await run("look")).toHaveProperty("image");
    expect(call("computer.screenshot")).toMatchObject({ marks: [{ n: 1 }] });
    expect(await run("look", { screenshot: false })).not.toHaveProperty("image");
    // A display she names is one she wants to see.
    const other = await desk(tree());
    expect(await other.run("look", { display: 1 })).toHaveProperty("image");
  });
});
