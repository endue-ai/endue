/** The Codex inbox shows what finished and opens its chat on request. */
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { icon } from "../../shell/icons";
import { codexActivity } from "../../system/codex-activity";
import { localText } from "./copy";
import { ago } from "./model";

export function mountCodexNotices(ctx: ShellCtx, chat: (id: string) => void) {
  const activity = codexActivity(ctx);
  const toggle = h("button", { class: "btn btn-xs local-inbox-toggle", type: "button" });
  const panel = h("section", { class: "local-inbox", hidden: true });
  const unread = () => activity.get().notices.filter((notice) => !notice.read).length;
  function draw(): void {
    const lang = ctx.store.get().lang;
    const tr = (key: Parameters<typeof localText>[1]) => localText(lang, key);
    const count = unread();
    const label = count ? localText(lang, "unreadCount", { n: count }) : tr("inbox");
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    render(toggle, () => [
      icon("bell", 18),
      count ? h("span", { class: "local-bell-count" }, count) : null,
    ]);
    render(panel, () => [
      h(
        "header",
        { class: "local-panel-head" },
        h("strong", {}, tr("inbox")),
        h(
          "button",
          {
            class: "btn btn-xs",
            type: "button",
            disabled: count === 0,
            "data-key": "codex-mark-all",
            onClick: activity.markAll,
          },
          tr("markAllRead"),
        ),
      ),
      activity.get().notices.length
        ? h(
            "ul",
            { class: "local-inbox-list" },
            activity.get().notices.map((row) =>
              h(
                "li",
                {},
                h(
                  "button",
                  {
                    class: "menu-item local-inbox-row",
                    type: "button",
                    "data-key": `codex-notice-${row.id}`,
                    "data-unread": String(!row.read),
                    "data-state": row.state,
                    onClick: () => {
                      activity.mark(row.id);
                      if (row.session) {
                        panel.hidden = true;
                        draw();
                        chat(row.session);
                      }
                    },
                  },
                  h("span", { class: "local-inbox-title" }, row.title),
                  h(
                    "span",
                    { class: "local-inbox-status" },
                    [
                      tr(
                        row.state === "failed"
                          ? "runFailed"
                          : row.state === "done"
                            ? "runDone"
                            : "runStopped",
                      ),
                      ago(lang, row.at, ctx.wall()),
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ),
                  row.preview ? h("span", { class: "local-inbox-preview" }, row.preview) : null,
                ),
              ),
            ),
          )
        : h("p", { class: "local-empty pop-muted" }, tr("noNotifications")),
    ]);
  }
  toggle.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    draw();
  });
  draw();
  return { toggle, panel, draw };
}
