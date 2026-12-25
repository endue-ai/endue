// @vitest-environment jsdom
// A view that covers the desk (Today, Chats at a glance) goes when the person asks for a window,
// which would open behind it. On the runtime itself: the browser stub's core, app frames played by
// the test and a window host that holds the windows beside the desk.
import type { AppManifest, BridgeEvent } from "@endue-ai/bridge";
import { afterEach, expect, it, vi } from "vitest";
import display from "../../../apps/display/app.json";
import { browserCore } from "./bridge/core";
import { openApps } from "./frames/testing";
import { createRuntime } from "./runtime";

const VIEW = "test.view";
const PALETTE = "test.palette";
const ASKS = "desk.asks";
const NOTES = "test.notes";
const FRAMES = [VIEW, PALETTE, ASKS, NOTES];

const ui = (id: string, more: Partial<AppManifest>): AppManifest => ({
  id,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  ...more,
});
const overlay = [{ id: "main", title: "Over", placement: "overlay" as const, hidden: true }];
const manifests: AppManifest[] = [
  display as AppManifest,
  ui(VIEW, {
    surfaces: overlay,
    contributes: { commands: [{ id: `${VIEW}.close`, title: "Close the view" }] },
  }),
  ui(PALETTE, { surfaces: overlay }),
  ui(ASKS, {
    surfaces: overlay,
    permissions: [{ permission: "perm:manage" }],
    contributes: { commands: [{ id: `${ASKS}.close`, title: "Close the question" }] },
  }),
  ui(NOTES, { surfaces: [{ id: "main", title: "Notes", placement: "center" }] }),
];

const section = (id: string) => document.querySelector<HTMLElement>(`[data-surface="${id}"]`);
const shows = (id: string) => section(id)?.hidden === false;

async function desk() {
  const root = document.createElement("div");
  const held = document.createElement("div");
  document.body.replaceChildren(root, held);
  const core = browserCore({ manifests });
  const runtime = createRuntime({
    root,
    bridge: core.client,
    apps: { url: () => "about:blank" },
    windows: {
      adopt: (_spec, surface) => held.append(surface),
      release: () => {},
    },
  });
  await openApps(runtime, [NOTES]);
  await vi.waitFor(() => expect(runtime.commands.has(`${VIEW}.close`)).toBe(true));
  /** The commands the view's page was asked to run, as Escape in it would. */
  const closed: string[] = [];
  const frame = (id: string) => {
    const found = section(id)?.querySelector("iframe")?.contentWindow;
    if (!found) throw new Error(`${id} has no frame`);
    return found;
  };
  // An overlay never shown sleeps until it is (ADR 0453): the keys going to it load it, as the key
  // that summons it does, and they go back to Notes.
  for (const id of [VIEW, PALETTE, ASKS]) {
    runtime.focusSurface(id);
    await vi.waitFor(() => frame(id));
  }
  runtime.focusSurface(NOTES);
  const send = (id: string, data: unknown) =>
    window.dispatchEvent(new MessageEvent("message", { data, source: frame(id) }));
  for (const id of FRAMES) {
    frame(id).addEventListener("message", ({ data }) => {
      const event = (data as { event?: BridgeEvent }).event;
      if (event?.event !== "cmd.invoked") return;
      closed.push(event.data.id);
      const { invocationId } = event.data;
      void core.client.call("cmd.answer", { invocationId }, { caller: id });
    });
    send(id, { type: "desk:hello" });
  }
  const show = (id: string, visible = true) => send(id, { type: "desk:visible", visible });
  show(VIEW);
  expect(shows(VIEW)).toBe(true);
  return { runtime, core, show, closed };
}

type Desk = Awaited<ReturnType<typeof desk>>;

/** The view is gone, at once, and its app closed it as Escape does. */
async function away(d: Desk): Promise<void> {
  expect(shows(VIEW)).toBe(false);
  await vi.waitFor(() => expect(d.closed).toEqual([`${VIEW}.close`]));
}

let open: Desk | undefined;
afterEach(() => {
  open?.runtime.dispose();
  document.body.replaceChildren();
});

it("opening an app puts the view away", async () => {
  open = await desk();
  await open.runtime.commands.run("desk.apps.open", { app: NOTES });
  await away(open);
});

it("an app that shows its window for a command puts the view away", async () => {
  open = await desk();
  open.show(NOTES);
  await away(open);
});

it("focusing a window puts the view away", async () => {
  open = await desk();
  void open.runtime.focusSurface(NOTES);
  await away(open);
});

it("a window the person moved to puts the view away, and one the window manager chose does not", async () => {
  open = await desk();
  open.runtime.followSurface(NOTES, true);
  expect(shows(VIEW)).toBe(true);
  open.runtime.followSurface(NOTES);
  await away(open);
});

it("a view the shell draws, with no app of its own, puts the view away", async () => {
  open = await desk();
  open.runtime.followSurface(null);
  await away(open);
});

it("showing an app that is off puts the view away", async () => {
  open = await desk();
  await open.runtime.commands.run("desk.display.show", { app: "test.off" }).catch(() => {});
  await away(open);
});

it("a window that opens by itself leaves the view", async () => {
  open = await desk();
  for (const change of ["disabled", "enabled"] as const)
    open.core.stub.emit({
      event: "app.changed",
      data: { app: NOTES, change, revision: 1 },
    } as BridgeEvent);
  await vi.waitFor(() => expect(section(NOTES)).not.toBeNull());
  open.runtime.openSurface({ id: "test.other", title: "Other" });
  expect(shows(VIEW)).toBe(true);
  expect(open.closed).toEqual([]);
});

it("a palette or a question over the view leaves it", async () => {
  open = await desk();
  open.show(PALETTE);
  open.show(ASKS);
  void open.runtime.focusSurface(ASKS);
  expect(shows(VIEW)).toBe(true);
  expect(open.closed).toEqual([]);
});

it("a palette and a question stay when a window is asked for", async () => {
  open = await desk();
  open.show(PALETTE);
  open.show(ASKS);
  void open.runtime.focusSurface(NOTES);
  await away(open);
  expect(shows(PALETTE)).toBe(true);
  expect(shows(ASKS)).toBe(true);
});
