// Keys and a scroll that name the app they are for, and a scroll all the way (ADR 0985), over apps that
// answer as the core does: which app gets them, where in its window, how far, and what is answered.
import { describe, expect, it } from "vitest";
import { createTools } from "../ui/tools.js";
import { type App, fakeDesk, type Loose, words } from "./desk-fake";
import { StubError } from "./harness";

/** An app whose window holds a page so many lines long; `line` is the one it shows first. */
function reader(pid: number, name: string, long = 250, at = [100, 100, 800, 600]) {
  const page = { line: 0 };
  const line = words("0");
  const app: App = {
    pid,
    name,
    window: { role: "Window", title: name, at: at as [number, number, number, number], of: [line] },
    scrolls: (lines) => {
      page.line = Math.min(Math.max(page.line + lines, 0), long);
      line.value = String(page.line);
    },
  };
  return Object.assign(app, { page });
}
const did = (acts: Loose[]) => acts.map(([method]) => method);

describe("keys for an app", () => {
  it("go to the one in front as they are, and bring another forward first", async () => {
    const saved: string[] = [];
    const editor = { ...reader(22, "Editor"), keys: { "cmd+s": () => void saved.push("Editor") } };
    const desk = fakeDesk([reader(11, "Browser"), editor]);
    const there = await desk.tool("keys", { keys: "cmd+c", app: "browser" });
    expect(did(desk.acts())).toEqual(["input.keys"]);
    expect(there.hint).toBeUndefined();
    const answer = await desk.tool("keys", { keys: "cmd+s", app: "22" });
    expect(did(desk.acts()).slice(1)).toEqual(["apps.activate", "input.keys"]);
    expect([desk.front(), saved]).toEqual(["Editor", ["Editor"]]);
    // Every act serves the call it came in, and she is told whom to give the front back to.
    expect(desk.acts().every(([, params]) => (params as Loose).invocationId === "i1")).toBe(true);
    expect([answer.app.name, answer.personApp.name]).toEqual(["Editor", "Browser"]);
    expect(answer.hint).toContain("switch back to Browser");
  });

  it("are not sent for an app that does not run or may not come forward", async () => {
    const refused = new StubError("permission_denied", "the person keeps it to themselves");
    const refuse = (method: string) => (method.endsWith("activate") ? refused : undefined);
    const desk = fakeDesk([reader(11, "Browser"), reader(22, "Editor")], { refuse });
    await expect(desk.tool("keys", { keys: "cmd+s", app: "메모" })).rejects.toThrow(
      "Open it first",
    );
    await expect(desk.tool("keys", { keys: "cmd+s", app: "Editor" })).rejects.toThrow(refused);
    expect(did(desk.acts()).includes("input.keys")).toBe(false);
  });
});

describe("a scroll in an app", () => {
  const places = (desk: ReturnType<typeof fakeDesk>) =>
    desk.of("input.scroll").map(({ params: { at, dy } }) => [at?.x, at?.y, dy]);
  const meant = (desk: ReturnType<typeof fakeDesk>) =>
    desk.of("input.scroll").map(({ params: { seen } }) => seen?.window);

  it("is made in the middle of what shows of its window, which stays behind", async () => {
    const wide = reader(22, "Wide", 250, [1000, 500, 880, 800]);
    const desk = fakeDesk([reader(11, "Browser"), wide]);
    await desk.tool("scroll", { dy: 15, app: "Browser" });
    const answer = await desk.tool("scroll", { dy: 5, app: "Wide" });
    // The second one's window goes past the screen's edges, which are 1440 and 900 along.
    expect(places(desk)).toEqual([
      [500, 400, 15],
      [1220, 700, 5],
    ]);
    expect([answer.app.name, answer.outcome, wide.page.line]).toEqual(["Wide", "changed", 5]);
    // The person has the front as before, so she is told of no app to give it back to.
    expect([desk.front(), did(desk.acts())]).toEqual(["Browser", ["input.scroll", "input.scroll"]]);
    expect(answer.personApp).toBeUndefined();
    // A place she says is the place, and with no app it is where the pointer is, as ever.
    await desk.tool("scroll", { dy: 3, app: "Browser", x: 500, y: 500 });
    await desk.tool("scroll", { dy: 3 });
    expect(places(desk).slice(2)).toEqual([
      [720, 450, 3],
      [undefined, undefined, 3],
    ]);
    // Each says which window it means, for the core to hold it to.
    expect(meant(desk)).toEqual([110, 220, 110, undefined]);
  });

  it("goes round what covers the middle, and keeps to the page", async () => {
    const page = reader(22, "Page", 250, [0, 0, 1000, 1000]);
    // What shows of the page ends with the screen, 900 down.
    const covers = async (at: [number, number, number, number]) => {
      const desk = fakeDesk([reader(11, "Editor", 250, at), page]);
      await desk.tool("scroll", { dy: 1, app: "Page" });
      const [act] = desk.of("input.scroll");
      return [desk.front(), act?.params.at.x, Math.round(act?.params.at.y)];
    };
    expect(await covers([0, 400, 1000, 500])).toEqual(["Editor", 500, 270]);
    expect(await covers([0, 0, 1000, 500])).toEqual(["Editor", 500, 630]);
    expect(await covers([300, 0, 300, 900])).toEqual(["Editor", 650, 450]);
    expect(await covers([400, 0, 600, 900])).toEqual(["Editor", 350, 450]);
    // Only its edge shows, where a list of its own may be: it comes forward.
    expect(await covers([200, 0, 800, 900])).toEqual(["Page", 500, 450]);
  });

  it("brings one forward that is covered, and says whose front it took", async () => {
    const [browser, notes] = [reader(11, "Browser"), reader(22, "Notes")];
    const desk = fakeDesk([browser, notes]);
    const answer = await desk.tool("scroll", { dy: 4, app: "Notes" });
    expect(did(desk.acts())).toEqual(["apps.activate", "input.scroll"]);
    expect([notes.page.line, browser.page.line]).toEqual([4, 0]);
    expect(answer.personApp.name).toBe("Browser");
    expect(answer.hint).toContain("switch back to Browser");
  });

  it("is held to its window where something the list does not tell of is over it", async () => {
    // The Dock's window is as large as the screen and lets everything through; a panel does not.
    const dock = { pid: 90, layer: 20, at: [0, 0, 1440, 900], through: true } as const;
    const wide = () => reader(22, "Wide", 250, [900, 100, 500, 600]);
    const through = fakeDesk([reader(11, "Browser"), wide()], {
      over: [{ ...dock, at: [...dock.at] }],
    });
    await through.tool("scroll", { dy: 2, app: "Wide" });
    expect([through.front(), places(through)]).toEqual(["Browser", [[1150, 400, 2]]]);

    const panel = fakeDesk([reader(11, "Browser"), wide()], {
      over: [{ pid: 91, layer: 3, at: [1000, 200, 400, 300] }],
    });
    await panel.tool("scroll", { dy: 2, app: "Wide" });
    expect([panel.front(), places(panel)]).toEqual(["Browser", [[1150, 520, 2]]]);

    // One as large as the screen that takes them after all: the app comes forward, and she is told.
    const veil = fakeDesk([reader(11, "Browser"), wide()], {
      over: [{ pid: 92, layer: 20, at: [0, 0, 1440, 900] }],
    });
    const asked = veil.tool("scroll", { dy: 2, app: "Wide" });
    await expect(asked).rejects.toThrow("covers that place");
    expect(did(veil.acts())).toEqual(["input.scroll", "apps.activate", "input.scroll"]);
    // And the one in front is not brought forward again for it.
    const before = veil.acts().length;
    await expect(veil.tool("scroll", { dy: 2, app: "Wide" })).rejects.toThrow("covers");
    expect(did(veil.acts()).slice(before)).toEqual(["input.scroll"]);
  });

  it("says that an app has no window instead of scrolling another's", async () => {
    const bar = { pid: 33, name: "Menu bar app", active: true };
    const answers: Record<string, object> = {
      "computer.apps.list": { apps: [bar] },
      "computer.windows": { windows: [], displays: [] },
    };
    const call = async (method: string) => answers[method];
    const scopes = () => ({ see: {}, control: {} });
    const run = createTools({ call }, scopes, {
      settings: { get: async () => undefined, set: async () => {} },
      t: (key) => key,
      call: async () => ({}),
    });
    const ask = run("endue.computer.scroll", { dy: 3, app: "Menu bar app" }, undefined);
    await expect(ask).rejects.toThrow("Menu bar app has no window to scroll in.");
  });

  it("goes on to the end of a page, up or down, and says when it is there already", async () => {
    const app = reader(11, "Browser");
    const desk = fakeDesk([app]);
    const down = await desk.tool("scroll", { to: "bottom", app: "Browser" });
    expect(app.page.line).toBe(250);
    // Three that moved it, and the one that found the end.
    expect(places(desk).map(([, , dy]) => dy)).toEqual([100, 100, 100, 100]);
    expect([down.outcome, down.end]).toEqual(["changed", true]);
    const again = await desk.tool("scroll", { to: "bottom", app: "Browser" });
    expect([again.outcome, desk.of("input.scroll").length]).toEqual(["same", 5]);
    expect(again.end).toBeUndefined();
    const up = await desk.tool("scroll", { to: "top" });
    expect([app.page.line, up.outcome]).toEqual([0, "changed"]);
  });

  it("ends in time on a page that has no end, and says so", async () => {
    const app = reader(11, "Feed", Number.POSITIVE_INFINITY);
    const desk = fakeDesk([app]);
    const start = desk.clock();
    const answer = await desk.tool("scroll", { to: "bottom", app: "Feed" });
    expect([answer.outcome, answer.end]).toEqual(["changed", false]);
    expect(desk.of("input.scroll").length).toBe(20);
    expect(desk.clock() - start).toBeLessThan(5000);
  });

  it("stops at once when the person takes over", async () => {
    let sent = 0;
    const cancelled = new StubError("cancelled", "the person stopped this");
    const refuse = (method: string) => {
      if (!method.endsWith("scroll")) return undefined;
      sent += 1;
      return sent > 2 ? cancelled : undefined;
    };
    const app = reader(11, "Browser", 10_000);
    const desk = fakeDesk([app], { refuse });
    await expect(desk.tool("scroll", { to: "bottom" })).rejects.toThrow(cancelled);
    expect([sent, app.page.line]).toEqual([3, 200]);
  });
});
