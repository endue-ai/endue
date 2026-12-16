// @vitest-environment jsdom
// Every desk command offered to agents carries its words in the desk's six languages (#1328, ADR
// 0495): the whole desk mounts, every definition is heard, and each one agents get is checked.
import { LANGUAGES } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserBridge } from "../bridge/browser";
import { browserCore } from "../bridge/core";
import { studioHandlers } from "../bridge/studio";
import { ManualClock } from "../clock";
import { type CommandSpec, Commands } from "../commands";
import { mountDesk } from "../shell/Desk";
import { DESK_WORDS, deskKeywords } from "./index";

/**
 * The commands every brain turn names whatever the line says (crates/desk-core core_tools.rs
 * `PINNED`, ADR 0670, ADR 0671 and ADR 0781): no line's words call for them, so they carry none.
 */
const PINNED = ["desk.eris.progress", "desk.eris.check", "desk.eris.split"];

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Every command the mounted desk defines, by id; and the core it registers them with. */
async function mounted() {
  const defined = new Map<string, CommandSpec>();
  const define = Commands.prototype.define;
  vi.spyOn(Commands.prototype, "define").mockImplementation(function (
    this: Commands,
    id: string,
    spec: CommandSpec,
  ) {
    defined.set(id, spec);
    return define.call(this, id, spec);
  });
  const core = browserCore({ manifests: [] });
  const root = document.createElement("div");
  document.body.append(root);
  const epoch = Date.parse("2026-12-12T09:00:00Z");
  const clock = new ManualClock();
  const desk = mountDesk({
    root,
    bridge: browserBridge({
      now: () => clock.now(),
      epoch,
      localAgents: { stepMs: 0 },
      studio: studioHandlers(),
    }),
    core: core.client,
    apps: { url: (id, path) => `/apps/${id}/${path}` },
    clock,
    epoch,
    platform: "mac",
    lang: "en",
  });
  await desk.ready;
  await desk.runtime.commands.settled();
  return { defined, core, desk };
}

describe("the desk's command words", () => {
  it("every agent-offered desk command has words in all six languages", {
    timeout: 30_000,
  }, async () => {
    const { defined, desk } = await mounted();
    const offered = [...defined].filter(([, spec]) => spec.agent).map(([id]) => id);
    expect(offered.length).toBeGreaterThan(100);
    const missing: string[] = [];
    for (const id of offered.filter((id) => !PINNED.includes(id))) {
      for (const lang of LANGUAGES) {
        if (!DESK_WORDS[id]?.[lang]?.length) missing.push(`${id} ${lang}`);
      }
    }
    expect(missing).toEqual([]);
    // What cmd.register takes: at most 32 keywords of at most 64 characters (specs/bridge cmd).
    for (const id of offered) {
      const words = deskKeywords(id, defined.get(id)?.keywords) ?? [];
      expect(words.length, id).toBeLessThanOrEqual(32);
      for (const word of words) expect(word.length, `${id}: ${word}`).toBeLessThanOrEqual(64);
    }
    // The table names no command the desk does not offer agents: a renamed one is found.
    expect(Object.keys(DESK_WORDS).filter((id) => !offered.includes(id))).toEqual([]);
    desk.dispose();
  });

  it("registers a command with its own words and the table's", { timeout: 30_000 }, async () => {
    const { core, desk } = await mounted();
    const { commands } = await core.client.call("cmd.list", {
      scope: { permission: "cmd:invoke", ids: ["desk.windows.*"] },
    });
    const close = commands.find((c) => c.id === "desk.windows.close");
    expect(close?.keywords).toEqual(
      expect.arrayContaining(["창 닫기", "ウィンドウを閉じる", "关闭窗口", "fermer la fenêtre"]),
    );
    const pin = commands.find((c) => c.id === "desk.windows.pin");
    // A definition's own words come first, the table's after, each once.
    expect(pin?.keywords?.slice(0, 2)).toEqual(["pin", "unpin"]);
    expect(pin?.keywords?.filter((k) => k === "unpin")).toHaveLength(1);
    expect(pin?.keywords).toContain("anheften");
    desk.dispose();
  });

  it("a command the table does not name keeps its own words", () => {
    expect(deskKeywords("desk.display.new-tab", ["new", "tab"])).toEqual(["new", "tab"]);
    expect(deskKeywords("desk.display.new-tab")).toBeUndefined();
  });
});
