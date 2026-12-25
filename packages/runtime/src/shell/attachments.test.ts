// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { ATTACH, Attachments, addFiles, fromSnapshot, MOST } from "./attachments";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { Store, sampleState } from "./state";

const PNG = "iVBORw0KGgo=";
const png = () =>
  new File([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], "shot.png", {
    type: "image/png",
  });

describe("what the person hands Eris with the next line (ED-12)", () => {
  let root: HTMLDivElement;
  let input: HTMLInputElement;
  let dispose: () => void;
  let store: Store;
  let attached: Attachments;
  let picked: string | null;
  const defined = new Map<string, () => unknown>();
  const brainSay = vi.fn();

  beforeEach(() => {
    brainSay.mockReset().mockResolvedValue({ text: "I see." });
    store = new Store(sampleState("en", 0));
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    root = document.createElement("div");
    root.className = "shell";
    document.body.append(root);
    attached = new Attachments();
    picked = "~/Documents/plan.md";
    const ctx = {
      store,
      wm,
      runtime: {
        commands: {
          list: () => [],
          has: () => false,
          run: async () => undefined,
          define: (id: string, spec: { run: () => unknown }) => {
            defined.set(id, spec.run);
            return () => defined.delete(id);
          },
        },
        notify: vi.fn(),
      },
      bridge: { brain: { say: brainSay } },
      eris: { say: vi.fn(), setState: vi.fn() },
      ticker: { animate: () => Promise.resolve() },
      reduced: () => true,
      keyOf: () => undefined,
      tr: (key: string, vars?: Record<string, string>) => `${key}${vars?.x ? `:${vars.x}` : ""}`,
      pickFile: () => Promise.resolve(picked),
    } as unknown as ShellCtx;
    dispose = mountComposer(root, ctx, attached);
    input = root.querySelector("input") as HTMLInputElement;
  });

  afterEach(() => {
    dispose();
    root.remove();
  });

  const chips = () =>
    [...root.querySelectorAll(".attach-chip .attach-name")].map((c) => c.textContent);

  function send(text: string) {
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }

  function paste(files: File[]) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files } });
    input.dispatchEvent(event);
    return event;
  }

  it("a_drop_adds_its_files_as_chips", async () => {
    const text = new File(["hello"], "notes.txt", { type: "text/plain" });
    expect(await addFiles(attached, [text, png()])).toBe(2);
    expect(chips()).toEqual(["notes.txt", "shot.png"]);
    expect(attached.list()[0]).toMatchObject({ mediaType: "text/plain", data: btoa("hello") });
    expect(root.querySelector(".attach-chips")?.hasAttribute("hidden")).toBe(false);
  });

  it("a_pasted_picture_is_a_chip_and_pasted_words_stay_words", async () => {
    const event = paste([png()]);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(chips()).toEqual(["shot.png"]));
    expect(paste([]).defaultPrevented).toBe(false);
  });

  it("attach_picks_a_file_that_goes_by_its_path", async () => {
    // The line has no Attach button: the command the list offers picks the file (ADR 0729).
    expect(root.querySelector(".attach-button")).toBeNull();
    await defined.get(ATTACH)?.();
    expect(chips()).toEqual(["plan.md"]);
    // The caret is back in the line, for what to say about it.
    expect(document.activeElement).toBe(input);
    picked = null;
    await defined.get(ATTACH)?.();
    expect(chips()).toEqual(["plan.md"]);
  });

  it("a_chip_is_removed_before_send", async () => {
    await addFiles(attached, [png()]);
    root.querySelector<HTMLButtonElement>(".attach-remove")?.click();
    expect(chips()).toEqual([]);
    send("hello");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]).toHaveLength(3);
  });

  it("send_hands_them_to_brain_say_and_clears_them", async () => {
    attached.add([{ id: "a", name: "plan.md", path: "~/Documents/plan.md" }]);
    await addFiles(attached, [png()]);
    send("what is in this picture?");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[4]).toEqual([
      { path: "~/Documents/plan.md" },
      { name: "shot.png", mediaType: "image/png", data: PNG },
    ]);
    expect(chips()).toEqual([]);
  });

  it("a_failed_send_keeps_them", async () => {
    brainSay.mockRejectedValueOnce(new Error("offline"));
    attached.add([{ id: "a", name: "plan.md", path: "~/Documents/plan.md" }]);
    send("read this");
    await vi.waitFor(() => expect(input.value).toBe("read this"));
    expect(chips()).toEqual(["plan.md"]);
  });

  it("a_sweep_snapshot_goes_as_a_picture", async () => {
    const context = {
      label: "Snapshot · 1 window",
      text: "[The person took a snapshot]",
      image: `data:image/png;base64,${PNG}`,
      path: "~/.desk/snapshots/endue-snapshot-1.png",
    };
    store.set((s) => ({ sweep: { ...s.sweep, context } }));
    send("what is this?");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("[The person took a snapshot]\n\nwhat is this?");
    expect(brainSay.mock.calls[0]?.[4]).toEqual([
      { name: "endue-snapshot-1.png", mediaType: "image/png", data: PNG },
    ]);
    expect(fromSnapshot({ label: "", text: "" })).toBeUndefined();
  });

  it("a_line_takes_at_most_ten", () => {
    const many = Array.from({ length: MOST + 2 }, (_, i) => ({ id: `${i}`, name: `${i}.txt` }));
    expect(attached.add(many)).toBe(MOST);
    expect(attached.add(many)).toBe(0);
  });
});
