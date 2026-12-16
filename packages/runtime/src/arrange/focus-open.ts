/**
 * A window desk.windows.focus is asked for that is open nowhere (ADR 0770): an agent's screen, an
 * endue agent's or space's window, a view of the shell's own or an app's window opens first, then
 * comes into sight, so "open my agents" does not fail on the one that was closed. Anything else is
 * not a window the desk knows how to open.
 */
import type { Ctx } from "../shell/actions";
import { windowShowing } from "../shell/agent-ref";
import { openView } from "../shell/windows";
import { ENDUE_AGENT_VIEW, ENDUE_SPACE_VIEW } from "../system/endue-ids";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";

const SHELL_VIEWS = new Set(["calendar", "tomorrow", "notes", "keys", "launcher"]);
const APP = "app:";

/** Whether `id` names a view the shell opens as a window of its own: an agent's, a space's or its own. */
export function opensAsView(id: string): boolean {
  if (id.startsWith(LOCAL_VIEW)) return isLocalAgent(id.slice(LOCAL_VIEW.length));
  if (id.startsWith(ENDUE_AGENT_VIEW) || id.startsWith(ENDUE_SPACE_VIEW)) return true;
  if (id.startsWith("agent:")) return id.length > "agent:".length;
  return SHELL_VIEWS.has(id);
}

/**
 * Open window `id`, which is open nowhere: the window that shows it then, or undefined when `id`
 * is not one the desk can open.
 */
export async function openWindow(ctx: Ctx, id: string): Promise<string | undefined> {
  if (opensAsView(id)) {
    await openView(ctx, id);
    return windowShowing(ctx.store.get(), id) ?? id;
  }
  if (id.startsWith(APP) && id.length > APP.length) {
    await ctx.runtime.commands.run("desk.apps.open", { app: id.slice(APP.length) });
    return windowShowing(ctx.store.get(), id) ?? id;
  }
  return undefined;
}
