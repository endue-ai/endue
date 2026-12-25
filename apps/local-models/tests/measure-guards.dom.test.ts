// @vitest-environment jsdom
// What Measure asks before it starts: on battery, while a model answers, and for a file the estimate
// says is too large.
import "./english";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { loadPanel } from "../ui/view-load.js";
import { GB, type Measuring, mountMeasure, QWEN } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  await mounted?.close();
  mounted = undefined;
});

const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
const button = (name: string, within: ParentNode = document) => {
  const found = [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  if (!found) throw new Error(`no button ${name}`);
  return found;
};
const press = (mount: Measuring) => {
  document.body.replaceChildren(loadPanel(mount.app as never, mount.file() as never));
  button("Measure").click();
};
const ended = (mount: Measuring) =>
  vi.waitFor(() => expect(mount.app.S.get().measuring).toBeNull(), { timeout: 8000 });

const REASONS: {
  what: string;
  says: RegExp;
  mount: () => Promise<Measuring>;
  /** Puts the reason in place once the app runs. */
  set?: (mount: Measuring) => unknown;
}[] = [
  {
    what: "on battery",
    says: /battery/i,
    mount: () =>
      mountMeasure({ outputs: { "/usr/bin/pmset -g batt": "Now drawing from 'Battery Power'\n" } }),
  },
  {
    what: "while this window writes an answer",
    says: /answering/i,
    mount: () => mountMeasure(),
    set: ({ app }) => app.S.set({ generating: { threadId: "t", nodeId: "n" } }),
  },
  {
    what: "while a server answers another app",
    says: /answering/i,
    mount: () => mountMeasure({ servers: ["llama"] }),
    set: async (mount) => {
      // Out of sight, so only Measure looks.
      mount.see("hidden");
      await mount.foreign(OPENAI_MODEL.id);
    },
  },
  {
    what: "with an estimate that is too large",
    says: /too large/i,
    mount: () => mountMeasure({ files: [{ ...QWEN, size: 60 * GB }] }),
  },
];

describe("Measure asks first", () => {
  it("Measure waits for a yes that names the reason", async () => {
    for (const { what, says, mount, set } of REASONS) {
      mounted = await mount();
      await set?.(mounted);
      const { spawns, chats, kept } = mounted;
      const started = () =>
        spawns("llama-server").length + chats.length + Object.keys(kept()).length;

      // No.
      press(mounted);
      await vi.waitFor(() => expect(dialog(), what).not.toBeNull());
      const text = dialog()?.textContent ?? "";
      expect(text, what).toMatch(says);
      for (const other of REASONS)
        if (String(other.says) !== String(says)) expect(text, what).not.toMatch(other.says);
      await new Promise((done) => setTimeout(done, 100));
      expect(started(), what).toBe(0);
      button("Cancel", dialog() as HTMLElement).click();
      await ended(mounted);
      expect(dialog(), what).toBeNull();
      expect(started(), what).toBe(0);

      // Escape is a no too.
      press(mounted);
      await vi.waitFor(() => expect(dialog(), what).not.toBeNull());
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await ended(mounted);
      expect(started(), what).toBe(0);

      // Yes.
      press(mounted);
      await vi.waitFor(() => expect(dialog(), what).not.toBeNull());
      button("Measure anyway", dialog() as HTMLElement).click();
      await vi.waitFor(() => expect(spawns("llama-server"), what).toHaveLength(1));
      await ended(mounted);
      expect(Object.keys(mounted.kept()), what).toHaveLength(1);
      await mounted.close();
    }

    // With none of them, there is no dialog.
    mounted = await mountMeasure();
    const added = vi.fn();
    const watch = new MutationObserver(() => dialog() && added());
    watch.observe(document.body, { childList: true, subtree: true });
    press(mounted);
    await vi.waitFor(() => expect(mounted?.spawns("llama-server")).toHaveLength(1));
    await ended(mounted);
    watch.disconnect();
    expect(added).not.toHaveBeenCalled();
    expect(Object.keys(mounted.kept())).toHaveLength(1);
  }, 30_000);
});
