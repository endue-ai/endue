// The band over the graph while a merge, rebase, cherry-pick or revert is stopped half way: what is
// in progress, how many files still conflict (each opens the conflict tool), and Continue, Skip and
// Abort. Continue waits until nothing conflicts.

import { fill, h, icon } from "./dom.js";
import { shortSha } from "./format.js";
import { operationDoing, t } from "./words.js";

/**
 * @param {import("./app.js").App} app @param {HTMLElement} host
 * @param {{ onProceed(how: "continue" | "skip" | "abort"): void, onResolve(path: string): void }} hooks
 */
export function createBanner(app, host, hooks) {
  function draw() {
    const s = app.get().snapshot;
    const op = s?.operation ?? null;
    host.hidden = !op;
    if (!s || !op) return;
    const conflicts = s.status.conflicts;
    const doing = operationDoing(op);
    fill(
      host,
      h("span.desk-banner-icon", null, icon(conflicts.length ? "alert" : "merge", 18)),
      h(
        "p",
        null,
        h(
          "b",
          null,
          s.operationHead
            ? t("banner.titleAt", { doing, sha: shortSha(s.operationHead) })
            : t("banner.title", { doing }),
        ),
        conflicts.length
          ? h(
              "span",
              null,
              ` — ${t("banner.conflicts", { count: conflicts.length })} `,
              ...conflicts
                .slice(0, 4)
                .map((c, i) =>
                  h(
                    "span",
                    null,
                    i ? ", " : "",
                    h(
                      "button.desk-btn.desk-btn-quiet.banner-file",
                      { type: "button", onClick: () => hooks.onResolve(c.path) },
                      c.path,
                    ),
                  ),
                ),
              conflicts.length > 4 ? ` ${t("banner.more", { count: conflicts.length - 4 })}` : "",
            )
          : h("span", null, ` — ${t("banner.resolved")}`),
      ),
      op === "rebase" || op === "cherry-pick"
        ? h(
            "button.desk-btn.is-xs",
            { type: "button", onClick: () => hooks.onProceed("skip") },
            t("banner.skip"),
          )
        : null,
      h(
        "button.desk-btn.is-xs",
        { type: "button", onClick: () => hooks.onProceed("abort") },
        t("banner.abort"),
      ),
      h(
        "button.desk-btn.desk-btn-primary.is-xs",
        {
          type: "button",
          disabled: conflicts.length > 0,
          title: conflicts.length ? t("banner.resolveFirst") : undefined,
          onClick: () => hooks.onProceed("continue"),
        },
        icon("check", 14),
        t("banner.continue"),
      ),
    );
  }
  app.subscribe((state, previous) => {
    if (state.snapshot !== previous.snapshot || state.lang !== previous.lang) draw();
  });
  draw();
}
