/**
 * What Eris keeps, on the desk (ADR 0667). `desk.eris.keeps.read` answers every store with its
 * size and last write (agents may read it); `desk.eris.keeps.erase` erases one store (`store`),
 * asks Eris to put the question that erases everything (`all`), or hands a typed line to that
 * question (`answer`), all for the person alone; `desk.eris.keeps.asking` says whether the
 * question waits and its number. "나에 대해 뭘 알아?" is answered here (`answer.ts`).
 */
import type { Commands } from "../commands";
import { answerAsk } from "../eris/ask-mount";
import { aboutMeLine, setAboutMe } from "./answer";
import { keepsText } from "./copy";
import { askEraseAll, askingAll, type EraseCtx, eraseKeep } from "./erase";
import { type KeepState, type KeepsCore, readKeeps } from "./read";
import { keepOf } from "./registry";

export const READ = "desk.eris.keeps.read";
export const ERASE = "desk.eris.keeps.erase";
export const ASKING = "desk.eris.keeps.asking";
/** Settings › Eris voice, at What Eris keeps. */
export const PAGE = { section: "voice", row: "eris-keeps" } as const;

export interface KeepsRead {
  stores: KeepState[];
}

type Ctx = EraseCtx & {
  runtime: EraseCtx["runtime"] & { commands: Pick<Commands, "define" | "run"> };
};

const AGENT =
  "Everything Eris keeps about the person on this computer, store by store: facts and preferences, turns she remembers, what she learned while working (words she misheard, ways that worked in apps, choices), conversations, work handed to agents, her name as the person says it, paired phones, chosen shortcuts, phrases the person taught her, the person's own words for her ear, what she brought up first, habits, pace, briefings, promises, her quality counts, recently closed windows and what was on screen while the person kept it on. Each has its count (in its own unit) or the bytes kept, when it was last written (ms), and whether it could not be read. Read it when the person asks what she knows or keeps about them; never read facts aloud from it.";

export function mountKeeps(c: Ctx, core: KeepsCore): () => void {
  const lang = () => c.store.get().lang;
  const commands = c.runtime.commands;
  const read = async (): Promise<KeepsRead> => ({ stores: await readKeeps(c, core) });
  const offs = [
    commands.define(READ, {
      title: () => keepsText(lang(), "command.read"),
      keywords: ["eris", "memory", "keeps", "privacy", "기억", "개인정보"],
      owner: "desk",
      run: read,
      agent: { description: AGENT, readOnly: true },
    }),
    commands.define(ERASE, {
      title: () => keepsText(lang(), "command.erase"),
      keywords: ["eris", "erase", "forget", "privacy", "지우기", "잊어"],
      owner: "desk",
      run: async (args) => {
        const given = (args ?? {}) as { store?: unknown; all?: unknown; answer?: unknown };
        if (typeof given.answer === "string") {
          const said = await answerAsk(c, given.answer);
          return { said: said ?? "" };
        }
        if (given.all === true) {
          askEraseAll(c, core);
          return { asked: true };
        }
        const keep = typeof given.store === "string" ? keepOf(given.store) : undefined;
        if (!keep) throw new Error("Name a store to erase, or all");
        await eraseKeep(c, core, keep);
        return { erased: keep.id };
      },
    }),
    commands.define(ASKING, {
      title: () => keepsText(lang(), "command.asking"),
      keywords: ["eris", "erase", "number"],
      owner: "desk",
      run: () => askingAll(c.store),
    }),
    setAboutMe(c.store, () =>
      read().then(({ stores }) => {
        void commands.run("desk.settings.open", PAGE).catch(() => {});
        return aboutMeLine(lang(), stores);
      }),
    ),
  ];
  return () => {
    for (const off of offs) off();
  };
}
