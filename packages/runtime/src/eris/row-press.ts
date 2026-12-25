/**
 * A press on a row of where Eris went (ADR 0409), on her card or in the task panel (ADR 0758): its
 * window forward, else its app, a local agent's screen, or an endue agent's conversation in its
 * window on the desk (the one its answer named, else the agent's newest; ADR 0774). With ⌘ held
 * (Ctrl off a Mac) an endue agent's conversation opens on endue.ai in the system browser. The folder
 * she works in is no app: its row opens the panel over the talk line (ADR 0892).
 */
import type { ShellCtx } from "../shell/context";
import { focusTab, showApp } from "../shell/windows";
import { openTalk, type Press } from "../system/endue-open";
import { FOLDER_ROW, type Row } from "./turn-model";

type Pressed = Pick<Row, "key" | "kind" | "window" | "agent">;

export function pressRow(ctx: ShellCtx, row: Pressed, url?: string, press?: Press): void {
  if (row.window) return void focusTab(ctx, row.window);
  if (row.key === FOLDER_ROW) return void ctx.runtime?.commands.run("desk.eris.folder");
  if (row.kind === "app") return void showApp(ctx, row.key.slice("app:".length));
  if (row.kind === "agent")
    return void ctx.runtime?.commands.run(
      "desk.agents.open",
      row.agent ? { agent: row.agent } : {},
    );
  if (row.kind !== "endue") return;
  openTalk(ctx, { ...(row.agent ? { agent: row.agent } : {}), ...(url ? { url } : {}) }, press);
}
