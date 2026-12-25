// @vitest-environment jsdom
// Every desk command offered to agents carries its words in the desk's six languages (#1328, ADR
// 0495): the whole desk mounts, every definition is heard, and each one agents get is checked.
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mounted } from "./desk-fixtures";
import { DESK_WORDS, deskKeywords } from "./index";

/**
 * The commands every brain turn names whatever the line says (crates/desk-core core_tools.rs
 * `PINNED`, ADR 0670, ADR 0671 and ADR 0781): no line's words call for them, so they carry none.
 */
const PINNED = ["desk.eris.progress", "desk.eris.check", "desk.eris.split"];

/** The names that are the same word in English and in that language. */
const SAME_WORD: Partial<Record<Language, string[]>> = {
  fr: ["desk.routines.list: Routines"],
  de: [1, 2, 3, 4].map((n) => `desk.shell.desktop-${n}: Desktop · ${n}`),
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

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

  it("every command of the desk's is named in the language the desk speaks", {
    timeout: 30_000,
  }, async () => {
    const { defined, desk } = await mounted();
    const names = () =>
      new Map(
        [...defined].map(([id, { title }]) => [id, typeof title === "function" ? title() : title]),
      );
    const english = names();
    expect(english.size).toBeGreaterThan(200);
    for (const lang of LANGUAGES.filter((one) => one !== "en")) {
      desk.runtime.settings.set("desk.language", lang);
      const named = names();
      const left = [...english].filter(([id, title]) => named.get(id) === title);
      expect(
        left.map(([id, title]) => `${id}: ${title}`),
        lang,
      ).toEqual(SAME_WORD[lang] ?? []);
      // What cmd.register takes: a name of 1 to 128 characters (specs/bridge cmd).
      const unfit = [...named].filter(([, title]) => title.length < 1 || title.length > 128);
      expect(unfit, lang).toEqual([]);
    }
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
