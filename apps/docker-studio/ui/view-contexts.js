// Contexts: every engine the docker program knows (docker context ls), the one the CLI uses by
// default and the one the studio uses (for itself only: the person's CLI is left as it is), a
// check that says whether each answers and with which version, and Use to switch the studio to it.

import { button, h, icon, pill } from "./dom.js";
import { failedPart } from "./errors.js";
import { contextName } from "./refs.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function createContexts(app) {
  /** @type {Map<string, { ok: true, text: string } | { ok: false, error: unknown } | "checking">} */
  const checks = new Map();
  const list = h("div.context-list");
  const noAnswer = (/** @type {string} */ name) => t("contexts.noAnswer", { name });
  const element = h("div.page", null, h("p.muted.head-note", null, t("contexts.note")), list);

  const check = async (/** @type {string} */ name) => {
    checks.set(name, "checking");
    draw();
    try {
      const { stdout } = await app.runner.run(["version", "--format", "{{.Server.Version}}"], {
        timeoutMs: 15_000,
        context: contextName(name),
      });
      checks.set(name, { ok: true, text: stdout.trim() });
    } catch (error) {
      checks.set(name, { ok: false, error });
    }
    draw();
  };

  const draw = () => {
    const { contexts, context } = app.store.state;
    const using = context || contexts.find((c) => c.current)?.name || "default";
    list.replaceChildren(
      ...contexts.map((c) => {
        const result = checks.get(c.name);
        const mine = c.name === using;
        const remote = /^(ssh|tcp|https?):/.test(c.endpoint);
        return h(
          `article.card.context-card${mine ? ".mine" : ""}`,
          null,
          h("span.hero-icon", null, icon(remote ? "globe" : "server", 22)),
          h(
            "div.context-text",
            null,
            h(
              "h3",
              null,
              c.name,
              mine ? pill(t("contexts.mine"), "ok") : null,
              c.current ? pill(t("contexts.cliDefault")) : null,
            ),
            h("p.muted", null, c.description || t(remote ? "contexts.remote" : "contexts.local")),
            h("code.mono", null, c.endpoint),
            result === "checking"
              ? h("p.context-check", null, h("span.spinner"), ` ${t("contexts.checking")}`)
              : result?.ok
                ? h(
                    "p.context-check.ok",
                    null,
                    icon("check", 13),
                    ` ${t("contexts.answers", { version: result.text })}`,
                  )
                : result || c.error
                  ? failedPart(result ? result.error : c.error, noAnswer(c.name))
                  : null,
          ),
          h(
            "div.context-actions",
            null,
            button({
              label: t("contexts.check"),
              icon: "pulse",
              kind: "desk-btn-quiet",
              onClick: () => void check(c.name),
            }),
            mine
              ? null
              : button({
                  label: t("contexts.use"),
                  icon: "plug",
                  kind: "desk-btn-primary",
                  onClick: () => app.useContext(c.name),
                }),
          ),
        );
      }),
    );
    if (contexts.length === 0)
      list.append(h("p.card-empty", null, icon("info"), t("contexts.none")));
  };

  draw();
  void app.engine.load("contexts").catch(() => {});
  return {
    element,
    title: t("contexts.title"),
    get subtitle() {
      const { context } = app.store.state;
      return context ? t("contexts.subtitle", { context }) : t("contexts.subtitleDefault");
    },
    /** @param {any} _s @param {Set<string>} changed */
    update(_s, changed) {
      if (changed.has("contexts") || changed.has("context")) draw();
    },
  };
}
