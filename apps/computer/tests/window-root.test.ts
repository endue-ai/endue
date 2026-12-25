// An app behind the person's is read from its window nearest the front (ADR 0976): read whole, it tells
// its menus before most of what the window holds, and the list has room for only so much.
import { describe, expect, it } from "vitest";
import { windowRoot } from "../ui/where.js";
import { button, fakeDesk, type Loose, window } from "./desk-fake";
import { StubError } from "./harness";

const box = (x: number) => ({ x, y: 100, width: 800, height: 600 });
const at = (path: number[], role: string, more = {}) => ({ path, role, enabled: true, ...more });
const listed = (id: number, x: number, more = {}) => ({
  id,
  pid: 530,
  bounds: box(x),
  layer: 0,
  onScreen: true,
  ...more,
});

/** What `windowRoot` answers where the app tells `nodes` and the system lists `windows`. */
function root(nodes: object[], windows: object[], fails = "") {
  const see = async (method: string): Promise<Loose> => {
    if (method === fails) throw new StubError("unsupported", method);
    return method === "computer.windows" ? { windows, displays: [] } : { nodes };
  };
  return windowRoot(see, 530);
}

describe("where an app behind is read", () => {
  const nodes = [
    at([], "AXApplication"),
    at([0], "AXWindow", { frame: box(0) }),
    at([1], "AXWindow", { frame: box(300.5), focused: true }),
    at([2], "AXMenuBar"),
  ];

  it("is its window nearest the front, wherever that is among what the app tells", async () => {
    const front = [listed(9, 0, { pid: 412 }), listed(22, 300), listed(21, 0)];
    expect(await root(nodes, front)).toEqual({ pid: 530, path: [1] });
    expect(await root(nodes, front.slice(2))).toEqual({ pid: 530, path: [0] });
    // One minimised or above the rest is not the one a person sees.
    const hidden = [listed(22, 300, { onScreen: false }), listed(23, 300, { layer: 3 })];
    expect(await root(nodes, [...hidden, listed(21, 0)])).toEqual({ pid: 530, path: [0] });
  });

  it("is the one with its keys, or its first, where the system lists none that fits", async () => {
    expect(await root(nodes, [])).toEqual({ pid: 530, path: [1] });
    expect(await root(nodes, [], "computer.windows")).toEqual({ pid: 530, path: [1] });
    expect(await root(nodes, [listed(22, 700)])).toEqual({ pid: 530, path: [1] });
    expect(await root(nodes.slice(0, 2), [])).toEqual({ pid: 530, path: [0] });
  });

  it("is the app itself where it shows no window or tells nothing", async () => {
    expect(await root([nodes[0], nodes[3]] as object[], [])).toEqual({ pid: 530, path: [] });
    expect(await root([], [], "computer.ax.tree")).toEqual({ pid: 530, path: [] });
  });

  it("leaves room for the window in the list of a look, whatever the app has for menus", async () => {
    const item = (i: number) => ({ role: "MenuItem", title: `항목 ${i}` });
    const menu = {
      role: "MenuBarItem",
      title: "파일",
      of: Array.from({ length: 400 }, (_, i) => item(i)),
    };
    const desk = fakeDesk([
      { pid: 22, name: "Notes", window: window("메모", []) },
      { pid: 11, name: "Mail", window: window("Mail", [button("답장")]), bar: [menu] },
    ]);
    const looked: Loose = await desk.tool("look", { app: "Mail" });
    expect(looked.elements.join("\n")).toMatch(/Button.*답장/);
    expect(looked.elements.join("\n")).not.toMatch(/항목/);
    expect(looked).toMatchObject({ truncated: false, behind: true });
  });
});
