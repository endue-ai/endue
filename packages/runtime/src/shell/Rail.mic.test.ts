// @vitest-environment jsdom
// The microphone indicator (#311): while anything captures, the rail's Listen tile is on, red for
// another app (ADR 0710), and says who listens; pressing it stops every capture. With nothing
// capturing it is Hey Eris.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureInForce } from "../bridge/types";
import type { ShellCtx } from "./context";
import { mountRail } from "./Rail";
import { Store, sampleState } from "./state";

const runtime = {
  keymap: { onChange: () => () => {}, bindings: () => [] },
  commands: { run: vi.fn(async () => undefined) },
};

describe("the microphone on the rail", () => {
  let root: HTMLDivElement;
  let store: Store;
  let dispose: () => void;
  let tell: ((captures: readonly CaptureInForce[]) => void) | undefined;
  const stopCapture = vi.fn(async (_id: string) => {});
  const request = vi.fn(async () => true);

  beforeEach(() => {
    stopCapture.mockClear();
    request.mockClear();
    store = new Store(sampleState("en", 0));
    store.set({ listening: false, popover: null });
    root = document.createElement("div");
    document.body.append(root);
    const ctx = {
      store,
      bridge: {
        perm: { request },
        audio: {
          levels: () => ({ user: [], eris: [] }),
          captures: (listener: (captures: readonly CaptureInForce[]) => void) => {
            tell = listener;
            return () => {
              tell = undefined;
            };
          },
          stopCapture,
        },
      },
      runtime,
      keyOf: () => "",
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    dispose = mountRail(root, ctx);
  });

  afterEach(() => {
    dispose();
    root.remove();
  });

  const listen = () => root.querySelector<HTMLButtonElement>('[data-rail="listen"]');
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it("while anything captures the Listen button shows the microphone is on", () => {
    expect(listen()?.classList.contains("is-on")).toBe(false);
    tell?.([{ captureId: "c1", caller: "example.notes" }]);
    const button = listen();
    expect(button?.classList.contains("is-on")).toBe(true);
    // Another app's: red, the person's to stop (ADR 0710).
    expect(button?.dataset.tone).toBe("danger");
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    const label = button?.getAttribute("aria-label") ?? "";
    expect(label).toContain("mic");
    expect(label).toContain("example.notes");
  });

  it("pressing it stops every capture, and kept listening with them (ADR 0711)", async () => {
    store.set({ keepListening: true });
    tell?.([
      { captureId: "c1", caller: "example.notes" },
      { captureId: "c2", caller: "example.other" },
    ]);
    listen()?.click();
    await settle();
    expect(stopCapture.mock.calls.map(([id]) => id)).toEqual(["c1", "c2"]);
    expect(store.get().keepListening).toBe(false);
    expect(request).not.toHaveBeenCalled();
    tell?.([]);
    expect(listen()?.classList.contains("is-on")).toBe(false);
    expect(listen()?.getAttribute("aria-label")).toBe("listenOff");
  });

  it("with nothing capturing it toggles Hey Eris as before", async () => {
    listen()?.click();
    await settle();
    expect(request).toHaveBeenCalledWith("mic");
    expect(stopCapture).not.toHaveBeenCalled();
    expect(store.get().listening).toBe(true);
  });
});

describe("a rail mounted while something captures", () => {
  it("shows the microphone on from the list the bridge hands it", () => {
    const store = new Store(sampleState("en", 0));
    store.set({ listening: false, popover: null });
    const root = document.createElement("div");
    document.body.append(root);
    const inForce = [{ captureId: "c1", caller: "example.notes" }];
    const ctx = {
      store,
      bridge: {
        perm: { request: vi.fn(async () => true) },
        audio: {
          levels: () => ({ user: [], eris: [] }),
          // As the shell bridge does: the list in force at once, then each change.
          captures: (listener: (captures: readonly CaptureInForce[]) => void) => {
            listener(inForce);
            return () => {};
          },
          stopCapture: vi.fn(async () => {}),
        },
      },
      runtime,
      keyOf: () => "",
      tr: (key: string) => key,
    } as unknown as ShellCtx;
    const dispose = mountRail(root, ctx);
    const button = root.querySelector('[data-rail="listen"]');
    expect(button?.classList.contains("is-on")).toBe(true);
    dispose();
    root.remove();
  });
});
