// @vitest-environment jsdom
// What a saved session shows (#590, #76): the windows of the saved files, the
// surface in use, and the surfaces each saved part names in its `shows` (the shell's open windows),
// read before the apps mount. desk.session reads the parts' values as data, without the shell.
import type { AppManifest } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { browserCore, memoryStore } from "../bridge/core";
import { PolicyHub } from "../hub";
import type { BuffersPolicy } from "./buffers";
import type { DeskContext } from "./context";
import { installSession, SESSION_KEY, type SessionOptions } from "./session";

const MANAGE = { permission: "app:manage" } as const;
const policy = (id: string): AppManifest => ({ id, version: "0.1.0", kind: "policy" });

/** desk.session on the stub core over a saved session with `parts`, or over none. */
async function shows(
  parts: unknown,
  options: SessionOptions & { settings?: object; window?: string } = {},
) {
  return (await start(parts, options)).shown;
}

async function start(
  parts: unknown,
  options: SessionOptions & { settings?: object; window?: string } = {},
) {
  const { window: key } = options;
  const saved = {
    version: 1,
    files: [{ path: "~/a.md", app: "test.notes", ...(key ? { window: key } : {}) }],
    focused: "test.focused",
    notices: [],
    parts,
  };
  const core = browserCore({
    manifests: [policy("desk.session")],
    store: memoryStore(parts === undefined ? {} : { [SESSION_KEY]: saved }),
  });
  const hub = new PolicyHub(core.client);
  hub.apply((await core.client.call("app.list", { scope: MANAGE })).apps);
  hub.settings.setLayer("session", { ...options.settings });
  const ctx = { hub, bridge: core.client, win: window, surfaces: { get: () => undefined } };
  const buffers = { buffers: { list: () => [], onChange: () => () => {} } };
  const session = installSession(
    ctx as unknown as DeskContext,
    buffers as unknown as BuffersPolicy,
    {
      focus: () => {},
      focused: () => null,
      notices: () => [],
      restoreNotices: () => {},
    },
    options,
  );
  const shown = await session.shows();
  const away = await session.away();
  session.dispose();
  return { shown, away };
}

describe("desk.session shows what its parts name", () => {
  it("counts the surfaces each saved part names in its shows, beside the files and the one in use", async () => {
    const shown = await shows({
      shell: { layouts: {}, drawer: [], shows: ["test.one", "test.two"] },
      other: { shows: ["test.three"] },
      plain: { pan: {} },
    });
    expect([...(shown ?? [])].sort()).toEqual(
      ["test.focused", "test.notes", "test.one", "test.three", "test.two"].sort(),
    );
  });

  it("a part's shows that is not a list of ids adds nothing", async () => {
    const shown = await shows({
      shell: { shows: "test.one" },
      other: { shows: [7, null, { id: "test.two" }, "test.three"] },
      empty: null,
    });
    expect([...(shown ?? [])].sort()).toEqual(["test.focused", "test.notes", "test.three"].sort());
    expect(await shows("not parts")).toEqual(new Set(["test.notes", "test.focused"]));
  });

  it("a file counts as the window of its app it was in", async () => {
    const shown = await shows({}, { window: "test.notes@2" });
    expect(shown).toEqual(new Set(["test.notes@2", "test.focused"]));
  });

  it("what a part has put away is told apart, and is none when no session would be put back", async () => {
    const parts = { shell: { shows: ["test.one"], away: ["test.two", 7] }, other: { away: "no" } };
    expect((await start(parts)).away).toEqual(new Set(["test.two"]));
    expect((await start(parts)).shown?.has("test.two")).toBe(false);
    expect((await start(parts, { hold: true })).away).toEqual(new Set());
    const settings = { "desk.session.restore": false };
    expect((await start(parts, { settings })).away).toEqual(new Set());
  });

  it("with no session to put back nothing is shown; in safe mode there is none to go by (ADR 0456)", async () => {
    expect(await shows(undefined)).toEqual(new Set());
    const settings = { "desk.session.restore": false };
    expect(await shows({}, { settings })).toEqual(new Set());
    expect(await shows({}, { hold: true })).toBeUndefined();
  });
});
