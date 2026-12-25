import type { LocalAgentSession } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { localText } from "./copy";
import type { Notice } from "./model";

export function codexChatActions(
  ctx: ShellCtx,
  selected: () => LocalAgentSession | undefined,
  changed: (session: LocalAgentSession) => void,
  notice: Notice,
) {
  const archive = h("button", {
    class: "btn btn-xs btn-outline local-archive-chat",
    type: "button",
  });
  let waiting = false;
  archive.addEventListener("click", async () => {
    const session = selected();
    const local = ctx.bridge.localAgents;
    if (!session || !local?.archive || waiting) return;
    waiting = true;
    draw();
    const archived = !session.archived;
    try {
      await local.archive(session.id, archived);
      changed({ ...session, archived });
    } catch (error) {
      const what = archived ? "archiveFailed" : "restoreFailed";
      notice({ title: localText(ctx.store.get().lang, what), error });
    } finally {
      waiting = false;
      draw();
    }
  });

  function draw(): void {
    const session = selected();
    const label = localText(
      ctx.store.get().lang,
      session?.archived ? "restoreChat" : "archiveChat",
    );
    archive.hidden = !session || !ctx.bridge.localAgents?.archive;
    archive.disabled = waiting;
    archive.title = label;
    archive.setAttribute("aria-label", label);
    render(archive, () => [icon("box", 15), h("span", {}, label)]);
  }
  return { archive, draw };
}
