/**
 * A press on a row of where Eris went (ADR 0409), on her card or in the task panel (ADR 0758): its
 * window forward, else its app, a local agent's screen, or an endue agent's conversation (the one
 * its answer named, else the agent's home).
 */
import type { ShellCtx } from "../shell/context";
import { focusTab, showApp } from "../shell/windows";
import { agentHome } from "../system/endue-ids";
import type { Row } from "./turn-model";

type Pressed = Pick<Row, "key" | "kind" | "window" | "agent">;

/** Where an endue agent's row goes on. */
export const conversationOf = (row: Pressed, url?: string) =>
  url ?? (row.agent ? agentHome(row.agent) : undefined);

export function pressRow(ctx: ShellCtx, row: Pressed, url?: string): void {
  if (row.window) return void focusTab(ctx, row.window);
  if (row.kind === "app") return void showApp(ctx, row.key.slice("app:".length));
  if (row.kind === "agent")
    return void ctx.runtime?.commands.run(
      "desk.agents.open",
      row.agent ? { agent: row.agent } : {},
    );
  if (row.kind !== "endue") return;
  const to = conversationOf(row, url);
  if (to) void ctx.bridge.studio?.open(to);
}
