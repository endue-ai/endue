/**
 * #2047, ADR 0963: the files open in an app missing at a start and its free windows wait in the
 * session record for it, are not opened or drawn, and come back at the start where it is; one the
 * person closed, or of an app gone for good, goes.
 */
import type { AppManifest } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore, memoryStore } from "../bridge/core";
import { PolicyHub } from "../hub";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";
import { installFiles } from "./files";
import { installSession, SESSION_KEY } from "./session";
import { type AppsKept, Carried, CarriedWindows } from "./session-kept";

const NOTES = "example.notes";
const SHEETS = "example.sheets";
const SINCE = "2027-01-01T00:00:00Z";

/** The desk holds `held`, keeps `missing` for later, and knows nothing of the rest. */
function apps(held: string[], missing: string[]): AppsKept {
  return {
    missing: (app) => missing.includes(app),
    keeps: (app) => held.includes(app) || missing.includes(app),
  };
}

type File = { path: string; app?: string };
const carried = () =>
  new Carried<File>(
    (file) => file.path,
    (file) => file.app,
  );

describe("Carried keeps a list's entries for apps the desk does not hold", () => {
  const a = { path: "~/a.md", app: NOTES };
  const b = { path: "~/b.csv", app: SHEETS };
  const c = { path: "~/c.csv", app: SHEETS };

  it("keeps what the record named of a missing app, before what is open now", () => {
    const kept = carried();
    kept.restore([b, a, { path: "~/loose.txt" }], apps([NOTES], [SHEETS]));
    expect(kept.held(b, apps([NOTES], [SHEETS]))).toBe(true);
    expect(kept.held(a, apps([NOTES], [SHEETS]))).toBe(false);
    expect(kept.save([a], apps([NOTES], [SHEETS]))).toEqual([b, a]);
    expect(kept.save([a], apps([NOTES], [SHEETS])), "every save, not once").toEqual([b, a]);
  });

  it("an app back without opening them keeps them for the next start; once open they are the desk's", () => {
    const kept = carried();
    kept.restore([b, c], apps([], [SHEETS]));
    expect(kept.save([], apps([SHEETS], []))).toEqual([b, c]);
    expect(kept.save([b], apps([SHEETS], []))).toEqual([c, b]);
    // The person closes b: gone, as any file the person closes.
    expect(kept.save([], apps([SHEETS], []))).toEqual([c]);
  });

  it("goes once its app is gone for good: removed by the person, or missing 90 days", () => {
    const kept = carried();
    kept.restore([b], apps([], [SHEETS]));
    expect(kept.save([], apps([], []))).toEqual([]);
    expect(kept.save([], apps([], [SHEETS])), "not back by itself").toEqual([]);
  });

  it("what was open as its app went missing (a removal that can be undone) waits too", () => {
    const kept = carried();
    expect(kept.save([a, b], apps([NOTES, SHEETS], []))).toEqual([a, b]);
    // The person closes a, and removes Sheets with keep: b's window and file went with it.
    expect(kept.save([], apps([NOTES], [SHEETS]))).toEqual([b]);
    expect(kept.save([], apps([NOTES], [])), "its seven days ended").toEqual([]);
  });

  it("an entry with no app is never kept", () => {
    const kept = carried();
    const loose = { path: "~/loose.txt" };
    kept.restore([loose], apps([], [SHEETS]));
    expect(kept.save([loose], apps([], [SHEETS]))).toEqual([loose]);
    expect(kept.save([], apps([], [SHEETS]))).toEqual([]);
  });
});

describe("CarriedWindows keeps a part's free windows with their slots", () => {
  const shell = {
    profile: "default",
    shows: [NOTES, SHEETS, `${SHEETS}@2`],
    slots: {
      [NOTES]: { slot: 0 },
      [SHEETS]: { slot: 1, at: { x: 4, y: 8 } },
      [`${SHEETS}@2`]: { slot: 2 },
    },
  };

  it("adds the windows of a missing app, every window of it, with their slots", () => {
    const windows = new CarriedWindows();
    windows.restore(shell, apps([NOTES], [SHEETS]));
    const live = { profile: "default", shows: [NOTES], slots: { [NOTES]: { slot: 3 } } };
    expect(windows.save(live, apps([NOTES], [SHEETS]))).toEqual({
      profile: "default",
      shows: [SHEETS, `${SHEETS}@2`, NOTES],
      slots: {
        [SHEETS]: { slot: 1, at: { x: 4, y: 8 } },
        [`${SHEETS}@2`]: { slot: 2 },
        [NOTES]: { slot: 3 },
      },
    });
    expect(windows.save(live, apps([NOTES], [])), "gone for good").toEqual(live);
  });

  it("leaves a value without shows as it is, and adds no slots where none were", () => {
    const windows = new CarriedWindows();
    windows.restore({ shows: [SHEETS] }, apps([], [SHEETS]));
    expect(windows.save(null, apps([], [SHEETS]))).toBeNull();
    expect(windows.save({ drawer: [] }, apps([], [SHEETS]))).toEqual({ drawer: [] });
    expect(windows.save({ shows: [] }, apps([], [SHEETS]))).toEqual({ shows: [SHEETS] });
  });

  it("reads an odd record as no windows", () => {
    const windows = new CarriedWindows();
    windows.restore({ shows: [3, null, SHEETS], slots: "x" }, apps([], [SHEETS]));
    expect(windows.save({ shows: [] }, apps([], [SHEETS]))).toEqual({ shows: [SHEETS] });
    windows.restore("odd", apps([], [SHEETS]));
    windows.restore({ shows: "odd" }, apps([], [SHEETS]));
  });
});

const policy = (id: string): AppManifest => ({ id, version: "0.1.0", kind: "policy" });
const viewer = (id: string, pattern: string): AppManifest => ({
  id,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: id, placement: "center" }],
  contributes: { files: [{ pattern, app: id }] },
});

/** desk.session over a record of a file and a window in Notes and in Sheets, which is missing. */
async function desk() {
  const saved = {
    version: 1,
    files: [
      { path: "~/b.csv", app: SHEETS, window: SHEETS },
      { path: "~/a.md", app: NOTES },
    ],
    focused: NOTES,
    notices: [],
    parts: {
      shell: { shows: [SHEETS, NOTES], slots: { [SHEETS]: { slot: 1 }, [NOTES]: { slot: 0 } } },
    },
  };
  const core = browserCore({
    manifests: [
      policy("desk.session"),
      policy("desk.files"),
      policy("desk.buffers"),
      viewer(NOTES, "*.md"),
    ],
    store: memoryStore({ [SESSION_KEY]: saved }),
  });
  const hub = new PolicyHub(core.client);
  const log: string[] = [];
  const ctx = {
    hub,
    bridge: core.client,
    win: {
      setTimeout: () => 0,
      clearTimeout: () => {},
      addEventListener() {},
      removeEventListener() {},
    },
    surfaces: { show: () => {}, get: () => ({}), overlay: () => false },
    share: () => {},
    request: async (app: string, command: string, args?: { path?: string }) => {
      log.push(`${app} ${command} ${args?.path ?? ""}`);
      return null;
    },
    mounted: () => true,
    launch: async (app: string) => {
      log.push(`launch ${app}`);
    },
    whenReady: () => Promise.resolve(),
    unmount: () => {},
  } as unknown as DeskContext;
  const buffers = installBuffers(ctx, { focus: () => {} });
  installFiles(ctx, buffers, vi.fn());
  const session = installSession(ctx, buffers, {
    focus: () => {},
    focused: () => NOTES,
    notices: () => [],
    restoreNotices: () => {},
  });
  // The shell part: what is open now is Notes' window alone, as Sheets' is not drawn.
  let restored: unknown;
  const live = { shows: [NOTES], slots: { [NOTES]: { slot: 0 } } };
  session.keep("shell", {
    save: () => live,
    restore: (value) => {
      restored = value;
    },
    onChange: () => () => {},
  });
  hub.apply(core.apps, [{ id: SHEETS, since: SINCE }]);
  await hub.commands.settled();
  const save = async () =>
    (await hub.commands.run("desk.session.save")) as {
      files: unknown;
      parts: { shell: unknown };
    };
  return { core, hub, log, session, save, restored: () => restored };
}

describe("desk.session keeps the files and windows of an app missing at a start", () => {
  it("opens nothing in it, and saves its file and window again for the start where it is", async () => {
    const d = await desk();
    await d.session.restore();
    expect(d.log.join("\n")).not.toContain(SHEETS);
    expect(d.log).toContain(`${NOTES} desk.files.visit ~/a.md`);
    const saved = await d.save();
    expect(saved.files).toEqual([
      { path: "~/b.csv", app: SHEETS, window: SHEETS },
      { path: "~/a.md", app: NOTES, window: NOTES },
    ]);
    expect(saved.parts.shell).toEqual({
      shows: [SHEETS, NOTES],
      slots: { [SHEETS]: { slot: 1 }, [NOTES]: { slot: 0 } },
    });
    // The part itself is given the record as it was.
    expect(d.restored()).toEqual({
      shows: [SHEETS, NOTES],
      slots: { [SHEETS]: { slot: 1 }, [NOTES]: { slot: 0 } },
    });
  });

  it("lets them go once app.list names Sheets no more", async () => {
    const d = await desk();
    await d.session.restore();
    d.hub.apply(d.core.apps, []);
    const saved = await d.save();
    expect(saved.files).toEqual([{ path: "~/a.md", app: NOTES, window: NOTES }]);
    expect(saved.parts.shell).toEqual({ shows: [NOTES], slots: { [NOTES]: { slot: 0 } } });
  });
});
