// @vitest-environment jsdom
// desk.session keeps the notices' history across a restart, but not a notice's picture (ADR 0958):
// it is for the moment the notice shows, as large as a page's first screen, and not for the store.
// A long history gives way to the windows it shares the record with (session-fit.ts).
import { type AppManifest, StubError } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { browserCore, type CoreStore, memoryStore } from "../bridge/core";
import { PolicyHub } from "../hub";
import type { Notice } from "../notify";
import { remotePages } from "../pages/remote";
import { sizeOf, VALUE_MOST } from "../store-value";
import { SurfaceHost } from "../surfaces";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";
import { installSession, type SavedSession, SESSION_KEY } from "./session";

const policy = (id: string): AppManifest => ({ id, version: "0.1.0", kind: "policy" });

const NOTICES: Notice[] = [
  {
    id: "desk-2",
    caller: "desk",
    title: "Weather is ready to install",
    level: "success",
    at: 2,
    held: false,
    actions: [{ label: "Install", command: "desk.eris.app.build.install", args: { app: "w" } }],
    picture: { src: "data:image/png;base64,iVBORw0KGgo=", width: 480, height: 560, alt: "Weather" },
  },
  { id: "desk-1", caller: "desk", title: "Backed up", level: "info", at: 1, held: false },
];

/** A store that refuses a value too large, as the core's does, and keeps the one before. */
function boundedStore(): CoreStore {
  const store = memoryStore({});
  return {
    get: store.get,
    set: (key, value) => {
      const size = sizeOf(value);
      if (size > VALUE_MOST)
        throw new StubError("invalid_params", `value is ${size} bytes; the limit is ${VALUE_MOST}`);
      store.set(key, value);
    },
  };
}

/** desk.session on the stub core over the history `notices` gives, newest first, as it stands. */
async function desk(notices: () => Notice[]) {
  const core = browserCore({
    manifests: [policy("desk.session"), policy("desk.buffers")],
    store: boundedStore(),
  });
  const hub = new PolicyHub(core.client);
  const transport = { post: () => {}, listen: () => () => {} };
  const surfaces = new SurfaceHost(
    document.body,
    () => {},
    undefined,
    remotePages(window, transport),
  );
  const ctx = {
    hub,
    bridge: core.client,
    win: window,
    surfaces,
    share: () => {},
    request: async () => null,
    mounted: () => true,
    launch: async () => {},
    whenReady: async () => {},
    unmount: () => {},
  } as unknown as DeskContext;
  const buffers = installBuffers(ctx, { focus: () => {} });
  const session = installSession(ctx, buffers, {
    focus: () => {},
    focused: () => null,
    notices,
    restoreNotices: () => {},
  });
  hub.apply(core.apps);
  await hub.commands.settled();
  await session.restore();
  const kept = async () =>
    (await core.client.call("store.get", { key: SESSION_KEY })).value as SavedSession | undefined;
  return { session, kept };
}

describe("desk.session's notices", () => {
  it("keeps each notice but its picture", async () => {
    const { session, kept } = await desk(() => [...NOTICES]);
    await session.save();
    const saved = (await kept())?.notices ?? [];
    expect(saved.map((n) => n.title)).toEqual(["Backed up", "Weather is ready to install"]);
    expect(saved.some((n) => "picture" in n)).toBe(false);
    expect(saved[1]?.actions).toEqual(NOTICES[0]?.actions);
    // What the desk holds keeps its picture while it runs.
    expect(NOTICES[0]?.picture?.alt).toBe("Weather");
    session.dispose();
  });

  it("saves the windows however long the history grows, with the notices that fit", async () => {
    const history: Notice[] = [];
    const { session, kept } = await desk(() => [...history].reverse());
    let shows = ["example.notes"];
    session.keep("shell", {
      save: () => ({ shows }),
      restore: () => {},
      onChange: () => () => {},
    });
    // 200 is what the history holds; an agent's answer in Korean makes a notice of some 600 bytes.
    for (let n = 1; n <= 200; n++) {
      const title = "에이전트가 답했습니다";
      history.push({ ...NOTICES[1], id: `n${n}`, title, body: "답 ".repeat(100), at: n } as Notice);
    }
    await session.save();
    const saved = (await kept())?.notices.map((n) => n.id) ?? [];
    expect(saved.length).toBeGreaterThan(50);
    expect(saved).toEqual(history.map((n) => n.id).slice(-saved.length));
    // The next window is saved too, and not only the first record that fits.
    shows = ["example.notes", "example.sheets"];
    await session.save();
    expect((await kept())?.parts).toEqual({ shell: { shows } });
    expect(history).toHaveLength(200);
    session.dispose();
  });
});
