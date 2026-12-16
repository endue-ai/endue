/**
 * Where the shell's links open (ADR 0774). endue.ai's and endue.live's pages show in the desk's own
 * Browser (`showOnDesk`, ADR 0223); with ⌘ held (Ctrl off a Mac) they open in the system browser,
 * as they did. An endue agent's conversation opens in the agent's window on the desk, on that
 * conversation (ADR 0411); ⌘ opens its page in the system browser. A conversation the window cannot
 * show (a space's, or an agent the desk does not list) shows in the desk's Browser.
 */
import type { ShellCtx } from "../shell/context";
import { agentHome, openEndueAgent, openOnWeb } from "./endue";
import { showOnDesk } from "./endue-web";

/** The press that opened a link: the keys it held. None for a link opened by a command. */
export type Press = Pick<MouseEvent, "metaKey" | "ctrlKey"> | undefined;

/** Whether `press` asks for the system browser: ⌘ on a Mac, Ctrl on the others. */
export function outside(ctx: Pick<ShellCtx, "platform">, press: Press): boolean {
  if (!press) return false;
  return ctx.platform === "mac" ? press.metaKey : press.ctrlKey;
}

/** Open one of endue.ai's or endue.live's pages: in the desk, or with ⌘ in the system browser. */
export async function openPage(ctx: ShellCtx, url: string, press?: Press): Promise<void> {
  if (outside(ctx, press)) return openOnWeb(ctx, url);
  await showOnDesk(ctx, url);
}

/** The agent and the conversation an agent's conversation page on endue.ai names. */
export function conversationAt(
  url: string | undefined,
): { agent: string; conversation: string } | undefined {
  const named = /^https:\/\/endue\.ai\/agents\/([^/?#]+)\/conversations\/([^/?#]+)$/u.exec(
    url ?? "",
  );
  const [, agent, conversation] = named ?? [];
  if (!agent || !conversation) return undefined;
  try {
    return { agent: decodeURIComponent(agent), conversation: decodeURIComponent(conversation) };
  } catch {
    return undefined;
  }
}

/**
 * Open an endue agent's conversation: the one `url` names (an agent's or a space's page), else the
 * agent's window as it opens. With ⌘ the page opens in the system browser.
 */
export function openTalk(ctx: ShellCtx, to: { agent?: string; url?: string }, press?: Press): void {
  const page = to.url ?? (to.agent ? agentHome(to.agent) : undefined);
  if (!page) return;
  if (outside(ctx, press)) return void openOnWeb(ctx, page).catch(() => undefined);
  const at = conversationAt(to.url);
  const agent = to.url ? at?.agent : to.agent;
  const listed = ctx.store.get().endue.agents.some((a) => a.id === agent);
  if (agent && listed && ctx.bridge.studio?.thread) openEndueAgent(ctx, agent, at?.conversation);
  else void showOnDesk(ctx, page).catch(() => undefined);
}
