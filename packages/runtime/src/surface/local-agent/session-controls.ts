import type { LocalAgentId, LocalAgentSession } from "@endue-ai/bridge";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { codexActivity } from "../../system/codex-activity";
import { hearSessions } from "../../system/local-agents";
import { codexChatActions } from "./codex-chat-actions";
import { mountCodexNotices } from "./codex-notices";
import { localText } from "./copy";
import type { Notice } from "./model";
import { mountProjectFiles } from "./project-files";
import { mountSessionLayout } from "./session-layout";

interface Actions {
  selected(): LocalAgentSession | undefined;
  changed(session: LocalAgentSession): void;
  open(id: string): void;
  notice: Notice;
  draw(): void;
  reload(): void;
}

export function sessionControls(ctx: ShellCtx, agent: LocalAgentId, act: Actions) {
  const el = h("div", { class: "local-session-controls", slot: "navigation" });
  // A session asked of this screen (the task panel's Open session, ADR 0763) is shown.
  const heard = hearSessions(ctx, agent, act.open);
  if (agent === "claude") {
    const layout = mountSessionLayout(ctx, (sort) => (sort ? act.reload() : act.draw()));
    el.append(layout.button, layout.panel);
    const off = () => {
      heard();
      layout.off();
    };
    return { el, draw: layout.draw, layout: layout.get, off };
  }
  el.slot = "actions";
  const activity = codexActivity(ctx);
  const tr = (key: Parameters<typeof localText>[1]) => localText(ctx.store.get().lang, key);
  const files = mountProjectFiles(
    ctx,
    () => act.selected()?.projectRoot ?? act.selected()?.cwd,
    act.notice,
  );
  const inbox = mountCodexNotices(ctx, act.open);
  const archive = codexChatActions(ctx, act.selected, act.changed, act.notice);
  const pin = h("button", {
    type: "button",
    class: "btn btn-xs btn-outline",
    onClick: () => {
      const session = act.selected();
      if (session) activity.pin(session);
    },
  });
  const pins = h("div", { class: "local-pins" });
  const reviews = h("button", {
    type: "button",
    class: "btn btn-xs",
    onClick: () => {
      activity.showReviews();
      act.reload();
    },
  });
  el.append(
    files.toggle,
    files.panel,
    inbox.toggle,
    inbox.panel,
    archive.archive,
    pin,
    pins,
    reviews,
  );
  const draw = () => {
    const s = act.selected(),
      data = activity.get();
    const pinned = data.pins.some((p) => p.id === s?.id);
    pin.hidden = !s;
    pin.textContent = tr(pinned ? "unpinChat" : "pinChat");
    pin.setAttribute("aria-pressed", String(pinned));
    pins.hidden = !data.pins.length;
    render(pins, () =>
      data.pins.length
        ? [
            h("strong", {}, tr("priority")),
            ...data.pins.map((p) =>
              h(
                "button",
                { type: "button", class: "btn btn-xs", onClick: () => act.open(p.id) },
                p.title,
              ),
            ),
          ]
        : [],
    );
    reviews.textContent = tr("showReviews");
    reviews.setAttribute("aria-pressed", String(data.showReviews));
    files.update();
    inbox.draw();
    archive.draw();
  };
  const off = activity.subscribe(draw);
  return {
    el,
    draw,
    activity,
    off: () => {
      off();
      files.off();
      heard();
    },
  };
}
