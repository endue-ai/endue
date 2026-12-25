// Every command the app itself adds to the desk is named in the desk's language (ADR 0250), as the
// runtime's own are: `packages/runtime/src/keywords/index.test.ts` mounts the desk without the app,
// so these are defined here, on a stand-in registry, and each name read in the six languages.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { installCliCommand } from "./cli-command";
import { installEditCommands } from "./edit-commands";
import { firstRunVoice } from "./eris-voice";
import { installUpdates, type UpdatesHost } from "./updates";

vi.mock("./host", () => ({ invoke: vi.fn(), listen: vi.fn() }));

const HERE = import.meta.dirname;
/** The modules that define commands, each installed below. */
const DEFINING = ["cli-command.ts", "edit-commands.ts", "eris-voice.ts", "updates.ts"];

/** Every command of the app's, by id, on a desk that speaks `state.lang`. */
async function defined() {
  const titles = new Map<string, () => string>();
  const state: { lang: Language } = { lang: "en" };
  const commands = {
    define: (id: string, spec: { title: string | (() => string) }) => {
      const { title } = spec;
      titles.set(id, typeof title === "function" ? title : () => title);
      return () => titles.delete(id);
    },
    has: () => false,
    run: async () => undefined,
  };
  const lang = () => state.lang;
  installEditCommands(commands, async () => undefined, lang);
  firstRunVoice(commands as never, lang);
  installCliCommand({
    // The OS's language is another one: what the person chose is what counts.
    lang: "ko",
    settings: {
      get: <T>(key: string, other: T) => (key === "desk.language" ? lang() : other) as T,
    },
    commands,
    notify: () => {},
    invoke: async () => undefined,
  });
  installUpdates({
    core: {
      call: (async () => ({
        state: "idle",
        channel: "stable",
        current: { version: "0.1.0" },
      })) as unknown as UpdatesHost["core"]["call"],
      onEvent: () => () => {},
    },
    ready: Promise.resolve(),
    language: { get: () => state, watch: () => () => {} },
    show: () => {},
    commands,
    notify: () => {},
    memory: { get: () => null, set: () => {} },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { titles, state };
}

describe("the names of the app's own commands", () => {
  it("are in the language the desk speaks", async () => {
    const { titles, state } = await defined();
    const names = () => new Map([...titles].map(([id, title]) => [id, title()]));
    const english = names();
    expect([...english.keys()].sort()).toEqual([
      "desk.cli.install",
      "desk.edit.copy",
      "desk.edit.cut",
      "desk.edit.paste",
      "desk.edit.paste-and-match-style",
      "desk.edit.redo",
      "desk.edit.select-all",
      "desk.edit.undo",
      "desk.eris.play-recording",
      "desk.update.about",
      "desk.update.apply",
      "desk.update.check",
      "desk.update.download",
      "desk.update.later",
      "desk.update.notes",
      "desk.update.on-restart",
    ]);
    for (const lang of LANGUAGES.filter((one) => one !== "en")) {
      state.lang = lang;
      const named = names();
      const left = [...english].filter(([id, title]) => named.get(id) === title);
      expect(left, lang).toEqual([]);
      // What cmd.register takes: a name of 1 to 128 characters (specs/bridge cmd).
      const unfit = [...named.values()].filter((t) => t.length < 1 || t.length > 128);
      expect(unfit, lang).toEqual([]);
      // Two commands of one name could not be told apart in the palette.
      expect(new Set(named.values()).size, lang).toBe(named.size);
    }
  });

  it("are all here: no other module of the app defines one", () => {
    const sources = readdirSync(HERE).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
    const defining = sources.filter((f) =>
      /commands\.define\(/.test(readFileSync(join(HERE, f), "utf8")),
    );
    expect(defining.sort()).toEqual(DEFINING);
  });
});
