// @vitest-environment jsdom
// The folder Eris works in, at the talk line (ADR 0892): the chip that goes with the next line, the
// panel it opens, what each part of it does, and the ways it closes.
import { BridgeClient, browserStub, type Language, type StubHandlers } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { CommandSpec } from "../commands";
import { CORE_SETTINGS } from "../core/defaults";
import { ShortcutRouter } from "../input";
import { Keymap } from "../keymap";
import { Settings } from "../settings";
import { Attachments } from "../shell/attachments";
import { mountComposer } from "../shell/Composer";
import type { ShellCtx } from "../shell/context";
import { t } from "../shell/copy";
import { emptyState, Store } from "../shell/state";
import { mountTalkChrome } from "../shell/TalkChrome";
import { Ticker } from "../shell/ticker";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { END, mountWork, OPEN } from "./mount";
import { workFor } from "./state";
import { workFake } from "./testing";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0).reverse()) off();
  document.body.replaceChildren();
});
const settled = () => new Promise((done) => setTimeout(done));

async function line(kind: string, lang: Language = "en", more: StubHandlers = {}) {
  const root = document.createElement("footer");
  document.body.append(root);
  const store = new Store(emptyState(lang));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const defined = new Map<string, CommandSpec>();
  const ran: { id: string; args: unknown }[] = [];
  const commands = {
    list: () => [],
    has: (id: string) => defined.has(id),
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    run: async (id: string, args?: unknown) => {
      ran.push({ id, args });
      return defined.get(id)?.run(args, {});
    },
  };
  const shortcuts = new ShortcutRouter({ platform: "mac" });
  const keymap = new Keymap(shortcuts, commands as never);
  const ticker = new Ticker(new ManualClock());
  const ctx = {
    store,
    wm,
    ticker,
    reduced: () => false,
    platform: "mac",
    keyOf: () => undefined,
    tr: (key: Parameters<typeof t>[1], vars?: Record<string, string>) => t(lang, key, vars),
    runtime: { commands, settings, shortcuts, keymap, focusSurface() {}, followSurface() {} },
    bridge: { agents: { card: async () => ({}) } },
    eris: { say() {}, setState() {}, talk() {} },
  } as unknown as ShellCtx;
  const fake = workFake((event) => stub.emit(event), kind);
  const stub = browserStub({ ...fake.handlers, ...more });
  const attached = new Attachments();
  cleanups.push(
    () => ticker.dispose(),
    mountComposer(root, ctx, attached),
    mountTalkChrome(root, ctx, attached),
    mountWork(ctx, new BridgeClient(stub)),
  );
  await settled();
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector) as T;
  const input = find<HTMLInputElement>("#composer-input");
  return {
    ctx,
    store,
    settings,
    defined,
    ran,
    fake,
    stub,
    input,
    find,
    chip: find<HTMLButtonElement>(".work-chip"),
    panel: find(".work-panel"),
    key: (key: string) => find<HTMLButtonElement>(`[data-key="${key}"]`),
    open: () => input.focus(),
  };
}

const press = (el: HTMLElement, key: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

describe("the chip", () => {
  it("shows the folder, its branch and what she may do, while the line is open", async () => {
    const { chip, open } = await line("folder");
    expect(chip.hidden).toBe(true);
    open();
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe("deskmain · Read and change");
    expect(chip.getAttribute("aria-label")).toBe("Eris works in desk, main, Read and change");
    expect(chip.title).toBe("~/code/desk");
  });

  it("offers a folder once the person has worked in one, and nothing before that", async () => {
    const before = await line("1");
    before.open();
    expect(before.chip.textContent).toBe("Work in a folder");
    expect(before.chip.hasAttribute("aria-label")).toBe(false);
    const never = await line("1", "en", {
      "work.get": () => ({ recent: [], confined: true, runs: [] }),
    });
    never.open();
    expect(never.chip.hidden).toBe(true);
  });

  it("is not there on a core that has no work in a folder", async () => {
    const { chip, open } = await line("1", "en", {
      "work.get": () => {
        throw new Error("unsupported");
      },
    });
    open();
    expect(chip.hidden).toBe(true);
  });

  it("goes when the line goes to an agent: the folder is hers", async () => {
    const { chip, open, store } = await line("folder");
    store.set({
      localAgents: [{ id: "claude", name: "Claude Code" } as never],
      floats: [{ view: "local:claude" } as never],
    });
    open();
    store.set({ talkTo: "local:claude" });
    expect(chip.hidden).toBe(true);
  });

  it("speaks the person's language", async () => {
    const { chip, open } = await line("folder", "ko");
    open();
    expect(chip.textContent).toBe("deskmain · 읽고 고치기");
    expect(chip.getAttribute("aria-label")).toContain("desk");
  });
});

describe("the panel", () => {
  it("opens from the chip with the keyboard in it, and holds nothing while closed", async () => {
    const { chip, open, panel, store } = await line("folder");
    expect(panel.childElementCount).toBe(0);
    open();
    chip.click();
    expect(store.get().popover).toBe("work");
    expect(panel.hidden).toBe(false);
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    expect(panel.contains(document.activeElement)).toBe(true);
    chip.click();
    expect(panel.hidden).toBe(true);
    expect(panel.childElementCount).toBe(0);
    expect(chip.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes by Escape and by writing, with the caret in the line", async () => {
    const { chip, open, panel, input } = await line("folder");
    open();
    chip.click();
    press(document.activeElement as HTMLElement, "Escape");
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    chip.click();
    input.focus();
    input.value = "고쳐 줘";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(panel.hidden).toBe(true);
    expect(input.value).toBe("고쳐 줘");
  });

  it("gives a folder of before, and the person writes on", async () => {
    const { chip, open, panel, input, key, fake } = await line("1");
    open();
    chip.click();
    key("work-recent-~/code/website").click();
    await settled();
    expect(fake.given).toEqual([{ path: "~/code/website", access: "edit" }]);
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(chip.textContent).toContain("website");
  });

  it("says why a folder was not taken, and stays open", async () => {
    const { chip, open, panel, key, fake } = await line("1");
    fake.picked = "~";
    open();
    chip.click();
    key("work-choose").click();
    await settled();
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain("too wide");
    fake.picked = null;
    key("work-choose").click();
    await settled();
    expect(panel.hidden).toBe(false);
  });

  it("changes what she may do, keeps the folder and lets it go", async () => {
    const { chip, open, panel, key, fake } = await line("folder");
    open();
    chip.click();
    key("work-access-read").click();
    await settled();
    expect(key("work-access-read").getAttribute("aria-checked")).toBe("true");
    const keep = () => key("work-keep") as unknown as HTMLInputElement;
    keep().click();
    await settled();
    expect(keep().checked).toBe(true);
    keep().click();
    await settled();
    expect(keep().checked).toBe(false);
    expect(fake.given).toEqual([
      { path: "~/code/desk", access: "read" },
      { path: "~/code/desk", access: "read", keep: true },
      { path: "~/code/desk", access: "read", keep: false },
    ]);
    key("work-end").click();
    await settled();
    expect(panel.hidden).toBe(false);
    expect(key("work-end")).toBeNull();
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it("sets when she asks, and follows a change made elsewhere", async () => {
    const { chip, open, key, settings, panel } = await line("folder");
    open();
    chip.click();
    const asks = () => key("work-asks") as unknown as HTMLSelectElement;
    expect(asks().value).toBe("important");
    asks().value = "every";
    asks().dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.approvals")).toBe("every");
    expect(panel.textContent).toContain("She also asks before each new program she runs.");
    settings.set("desk.eris.approvals", "never");
    expect(asks().value).toBe("never");
    expect(panel.textContent).toContain("In a folder she still asks");
  });

  it("says when this computer cannot keep a command in the folder", async () => {
    const { chip, open, panel, key } = await line("open");
    open();
    chip.click();
    expect(panel.textContent).toContain("cannot keep a command inside the folder");
    // Reading only, she runs nothing: there is nothing to keep in.
    key("work-access-read").click();
    await settled();
    expect(panel.textContent).not.toContain("cannot keep a command inside the folder");
  });

  it("lists what she runs now, stops one, and says which", async () => {
    const { chip, open, panel, key, fake, stub, ctx } = await line("folder");
    const run = {
      runId: "r1",
      command: "npm run dev",
      folder: "~/code/desk",
      startedAt: "2026-12-22T00:00:00Z",
    };
    fake.runs = [run];
    open();
    chip.click();
    await settled();
    expect(panel.querySelector(".work-command")?.textContent).toBe("npm run dev");
    expect(key("work-stop-r1").getAttribute("aria-label")).toBe("Stop npm run dev");
    key("work-stop-r1").click();
    await settled();
    expect(stub.calls.some((call) => call.method === "work.stop")).toBe(true);
    expect(panel.querySelector(".work-command")).toBeNull();
    expect(workFor(ctx.store).now().runs).toEqual([]);
  });

  it("keeps its parts while nothing changed, so a press lands", async () => {
    const { chip, open, key, store } = await line("folder");
    open();
    chip.click();
    await settled();
    const button = key("work-end");
    store.set((s) => ({ composer: { ...s.composer, text: "" } }));
    expect(key("work-end")).toBe(button);
  });

  it("opens the settings of her rules and limits", async () => {
    const { chip, open, panel, key, ran } = await line("folder");
    open();
    chip.click();
    key("work-settings").click();
    expect(panel.hidden).toBe(true);
    expect(ran.at(-1)).toEqual({
      id: "desk.settings.open",
      // Eris › Work holds a folder's rules (ADR 0945).
      args: { section: "voice", tab: "work", row: "desk.eris.work-rules" },
    });
  });
});

describe("the commands", () => {
  it("open the panel over the line to her, and end the work", async () => {
    const { ctx, defined, panel, store, input } = await line("folder");
    store.set({ talkTo: "local:claude" });
    await ctx.runtime.commands.run(OPEN);
    expect(store.get()).toMatchObject({ talkTo: null, popover: "work", composer: { open: true } });
    expect(panel.hidden).toBe(false);
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(input);
    await ctx.runtime.commands.run(END);
    await settled();
    expect(workFor(store).now().folder).toBeNull();
    // Only the person gives her a folder: no agent is told of either command.
    for (const id of [OPEN, END]) {
      expect(defined.get(id)).toMatchObject({ owner: "desk" });
      expect(defined.get(id)).not.toHaveProperty("agent");
    }
  });
});
