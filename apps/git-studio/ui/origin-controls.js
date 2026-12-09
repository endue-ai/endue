// Mutations are started by a person in the Origin dashboard. The form names the remote target and
// the controller rechecks origin immediately before sending anything that changes it.

import { h } from "./dom.js";
import { parseOrigin } from "./origin-model.js";
import { ask, menu } from "./overlay.js";
import { describe, Said, t } from "./words.js";

/**
 * @typedef {import("./origin-model.js").Origin} Origin
 * @typedef {{ root: string, origin: Origin, api: ReturnType<import("./origin-api.js").originApi> }} Target
 * @param {import("./app.js").App} app
 * @param {HTMLElement} layer
 * @param {() => Target | null} selected
 * @param {(notice: string, error: boolean) => void} report
 * @param {() => void} refresh
 */
export function originControls(app, layer, selected, report, refresh) {
  let inFlight = false;

  /**
   * @param {Target} target
   * @param {import("./overlay.js").Ask} form
   * @param {string | ((result: unknown) => string)} success
   * @param {(values: Record<string, string | boolean>, check: () => void) => Promise<unknown>} send
   */
  async function change(target, form, success, send) {
    if (inFlight || selected() !== target) return;
    inFlight = true;
    const active = /** @type {HTMLElement | null} */ (layer.ownerDocument.activeElement);
    const check = () => {
      if (selected() !== target)
        throw new Said(
          "originSelected",
          "The selected origin changed. Open its dashboard and review the action again.",
        );
    };
    try {
      const values = await ask(layer, form);
      if (active?.isConnected) active.focus();
      if (!values) return;
      check();
      const { stdout } = await app.git.run(["remote", "get-url", "origin"], { cwd: target.root });
      if (parseOrigin(stdout.trim())?.web !== target.origin.web)
        throw new Said(
          "originChanged",
          "The repository's origin changed. Refresh the dashboard and review the action again.",
        );
      check();
      report(t("origin.updating", { path: target.origin.path }), false);
      const result = await send(values, check);
      if (selected() !== target) return;
      report(typeof success === "string" ? success : success(result), false);
      refresh();
    } catch (error) {
      if (selected() === target) report(describe(error), true);
    } finally {
      inFlight = false;
    }
  }

  return {
    createRequest(/** @type {Target} */ target) {
      const snapshot = app.get().snapshot;
      const pull = target.origin.program === "gh";
      void change(
        target,
        {
          title: t(pull ? "origin.createPullTitle" : "origin.createMergeTitle"),
          confirm: t(pull ? "origin.createPullConfirm" : "origin.createMergeConfirm"),
          body: t("origin.createBody", { path: target.origin.path }),
          fields: [
            {
              name: "source",
              label: t("origin.source"),
              value: snapshot?.status.branch ?? "",
            },
            { name: "target", label: t("origin.target"), placeholder: "main" },
            { name: "title", label: t("origin.title") },
            { name: "body", label: t("origin.description"), kind: "textarea" },
          ],
          check: ({ source, target, title }) =>
            !source || !target || !title
              ? t("origin.needBranches")
              : source === target
                ? t("origin.sameBranch")
                : /:/.test(`${source}${target}`)
                  ? t("origin.branchNames")
                  : null,
        },
        t(pull ? "origin.createdPull" : "origin.createdMerge"),
        (values) =>
          target.api.createRequest({
            source: String(values.source),
            target: String(values.target),
            title: String(values.title),
            body: String(values.body),
          }),
      );
    },

    requestMenu(
      /** @type {Target} */ target,
      /** @type {import("./origin-model.js").Request} */ request,
      /** @type {import("./origin-model.js").Stack[]} */ children,
      /** @type {MouseEvent} */ event,
    ) {
      const github = target.origin.program === "gh";
      const prefix = github ? "#" : "!";
      const reference = `${prefix}${request.number}`;
      const description = h(
        "div.origin-dialog-context",
        null,
        h("strong", null, `${reference} ${request.title}`),
        h("span", null, `${request.source} → ${request.target}`),
        h("span.desk-muted", null, target.origin.path),
      );
      /** @param {"close" | "reopen" | "merge"} action */
      const entry = (action) => {
        const label = t(`origin.${action}${github ? "Pull" : "Merge"}`);
        return {
          label,
          danger: action === "close",
          run: () =>
            void change(
              target,
              {
                title: t("origin.actionTitle", { label, reference }),
                confirm: label,
                body:
                  action === "merge" && children.length
                    ? h(
                        "div.origin-dialog-context",
                        null,
                        description,
                        h(
                          "span",
                          null,
                          t("origin.mergeFirst", {
                            list: children
                              .map(({ request }) => `${prefix}${request.number}`)
                              .join(", "),
                          }),
                        ),
                      )
                    : description,
                danger: action === "close",
                fields:
                  github && action === "merge"
                    ? [
                        {
                          name: "method",
                          label: t("origin.method"),
                          kind: "select",
                          value: "merge",
                          options: [
                            { value: "merge", label: t("origin.methodMerge") },
                            { value: "squash", label: t("origin.methodSquash") },
                            { value: "rebase", label: t("origin.methodRebase") },
                          ],
                        },
                      ]
                    : [],
              },
              (result) =>
                result === "submitted"
                  ? t("origin.submitted", { reference })
                  : t(
                      action === "reopen"
                        ? "origin.wasReopened"
                        : action === "close"
                          ? "origin.wasClosed"
                          : "origin.wasMerged",
                      { reference },
                    ),
              (values, check) =>
                target.api.changeRequest(request, action, String(values.method ?? "merge"), check),
            ),
        };
      };
      const items = request.state === "Closed" ? [entry("reopen")] : [entry("close")];
      if (request.state === "Open") items.unshift(entry("merge"));
      menu(layer, point(event), items);
    },

    publish(/** @type {Target} */ target) {
      void change(
        target,
        {
          title: t("origin.publishTitle"),
          confirm: t("origin.publish"),
          body: t("origin.publishBody", { path: target.origin.path }),
          fields: [
            { name: "tag", label: t("origin.existingTag"), placeholder: "v1.2.0" },
            { name: "title", label: t("origin.releaseTitle") },
            { name: "notes", label: t("origin.releaseNotes"), kind: "textarea" },
          ],
          check: ({ tag, title }) => (tag && title ? null : t("origin.needTag")),
        },
        t("origin.published"),
        (values) =>
          target.api.publish({
            tag: String(values.tag),
            title: String(values.title),
            notes: String(values.notes),
          }),
      );
    },

    releaseMenu(
      /** @type {Target} */ target,
      /** @type {import("./origin-model.js").Release} */ release,
      /** @type {MouseEvent} */ event,
    ) {
      menu(layer, point(event), [
        {
          label: t("origin.editRelease"),
          run: () =>
            void change(
              target,
              {
                title: t("origin.editTitle", { tag: release.tag }),
                confirm: t("origin.saveRelease"),
                body: target.origin.path,
                fields: [
                  { name: "title", label: t("origin.releaseTitle"), value: release.name },
                  {
                    name: "notes",
                    label: t("origin.releaseNotes"),
                    kind: "textarea",
                    value: release.notes,
                  },
                ],
                check: ({ title }) => (title ? null : t("origin.needTitle")),
              },
              t("origin.updated", { tag: release.tag }),
              (values) =>
                target.api.editRelease(release, {
                  title: String(values.title),
                  notes: String(values.notes),
                }),
            ),
        },
        {
          label: t("origin.deleteRelease"),
          danger: true,
          run: () =>
            void change(
              target,
              {
                title: t("origin.deleteTitle", { tag: release.tag }),
                confirm: t("origin.deleteRelease"),
                danger: true,
                body: t("origin.deleteBody", { path: target.origin.path }),
              },
              t("origin.deleted", { tag: release.tag }),
              () => target.api.deleteRelease(release),
            ),
        },
      ]);
    },
  };
}

function point(/** @type {MouseEvent} */ event) {
  const bounds = /** @type {HTMLElement} */ (event.currentTarget).getBoundingClientRect();
  return { x: bounds.left, y: bounds.bottom };
}
