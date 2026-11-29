// desk.windows.find: the palette's Windows group (#304). Every open window, on every desktop and out
// of the canvas, found by its title, its app or its desktop's name, each choosing
// desk.windows.focus, which switches desktops first when it has to (focus-desktop.test.ts).
import { BridgeClient, type BridgeEvent, browserStub, stubCommands } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Commands } from "../commands";
import type { DesktopId, SurfacePlacement } from "../modes/types";
import type { Ctx } from "../shell/actions";
import { Store, sampleState } from "../shell/state";
import { testWindowManager } from "../wm/testing";
import type { Edit } from "../wm/types";
import { takeDesk } from "../wm/view";
import { FOCUS } from "./commands";
import { defineFindWindows, FIND } from "./find";

const TITLES: Record<string, string> = {
  calendar: "Calendar",
  notes: "Meeting notes",
  tomorrow: "Plan for tomorrow",
  song: "Morning song",
};
const APPS: Record<string, string> = {
  "endue.notes": "Notes",
  "endue.calendar": "Calendar",
  "endue.player": "Player",
};

const at = (id: string, app: string): SurfacePlacement => ({
  id,
  app,
  x: 10,
  y: 20,
  w: 400,
  h: 300,
  pinned: false,
});
const place = (desktop: DesktopId, placement: SurfacePlacement): Edit => ({
  op: "place",
  desktop,
  placement,
});

async function desk() {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const stub = browserStub({ ...registry.handlers });
  const commands = new Commands(new BridgeClient(stub));
  const store = new Store(sampleState("en", 0));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  await wm.edit([
    place("1", at("calendar", "endue.calendar")),
    place("1", at("notes", "endue.notes")),
    place("2", at("tomorrow", "endue.notes")),
    // Popped out of the canvas into an OS window of its own (issue 235).
    place("2", { ...at("song", "endue.player"), out: { x: 40, y: 40, w: 300, h: 200 } }),
    { op: "rename-desktop", desktop: "2", name: "Home" },
  ]);
  const ctx = { store, wm, runtime: { commands } } as unknown as Ctx;
  defineFindWindows(ctx, {
    title: (p) => TITLES[p.id] ?? p.id,
    app: (id) => APPS[id] ?? id,
  });
  await commands.settled();
  return { commands };
}

describe("desk.windows.find", () => {
  it("lists the open windows with title, app and desktop", async () => {
    const { commands } = await desk();
    expect(await commands.run(FIND, { query: "tomorrow" })).toEqual({
      results: [
        {
          id: "tomorrow",
          title: "Plan for tomorrow",
          detail: "Notes · desktop Home",
          kind: "window",
          actions: [{ command: FOCUS, title: "Switch to window", args: { window: "tomorrow" } }],
        },
      ],
    });
    // By the app's name: both Notes windows, the desktop in front first.
    const notes = (await commands.run(FIND, { query: "notes" })) as { results: { id: string }[] };
    expect(notes.results.map((r) => r.id)).toEqual(["notes", "tomorrow"]);
    // By the desktop's name.
    const home = (await commands.run(FIND, { query: "home" })) as { results: { id: string }[] };
    expect(home.results.map((r) => r.id)).toEqual(["tomorrow"]);
    // A window popped out of the canvas is found too, said to be in a window of its own.
    expect(await commands.run(FIND, { query: "song" })).toEqual({
      results: [
        {
          id: "song",
          title: "Morning song",
          detail: "Player · in a window of its own",
          kind: "window",
          actions: [{ command: FOCUS, title: "Switch to window", args: { window: "song" } }],
        },
      ],
    });
    // At most `limit`, and nothing for nothing typed.
    const one = (await commands.run(FIND, { query: "e", limit: 1 })) as { results: unknown[] };
    expect(one.results).toHaveLength(1);
    expect(await commands.run(FIND, { query: "zzz" })).toEqual({ results: [] });
  });
});
