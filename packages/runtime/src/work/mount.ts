/**
 * Eris's work in a folder, on the desk (ADR 0892): its state follows the core, and the palette and
 * the talk line's list have two commands of it: open the panel over the talk line, and end the work
 * in the folder. Neither is offered to an agent: the person gives a folder, or answers her asking.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { workText } from "./copy";
import { workFor } from "./state";

export const OPEN = "desk.eris.folder";
export const END = "desk.eris.folder-stop";
/** The words both are found by: keywords/*.json has those of the commands agents are offered. */
const KEYWORDS = [
  ...["folder", "project", "code", "work"],
  ...["폴더", "프로젝트", "코드", "코딩", "작업"],
  ...["フォルダー", "プロジェクト", "コード", "作業"],
  ...["文件夹", "项目", "代码", "工作"],
  ...["dossier", "projet", "coder", "travailler"],
  ...["Ordner", "Projekt", "programmieren", "arbeiten"],
];

export function mountWork(
  ctx: Pick<ShellCtx, "store" | "runtime">,
  core: Pick<BridgeClient, "call" | "onEvent">,
): () => void {
  const work = workFor(ctx.store);
  const { commands } = ctx.runtime;
  const title = (key: "command.open" | "command.clear") => () =>
    workText(ctx.store.get().lang, key);
  const offs = [
    work.follow(core),
    commands.define(OPEN, {
      title: title("command.open"),
      owner: "desk",
      keywords: KEYWORDS,
      // The line goes to her, open, with the panel over it.
      run: () => {
        ctx.store.set((s) => ({
          talkTo: null,
          composer: { ...s.composer, open: true, text: "", selected: 0 },
          popover: "work",
        }));
      },
    }),
    commands.define(END, {
      title: title("command.clear"),
      owner: "desk",
      keywords: KEYWORDS,
      run: () => work.end(),
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
