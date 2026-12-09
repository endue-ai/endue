// Origin rows: a semantic nested merge stack, releases, and CI runs with lazy job details.

import { button, fill, h, icon } from "./dom.js";
import { isOpen, stackRequests, statusTone } from "./origin-model.js";
import { describe, lang, t } from "./words.js";

/** @typedef {(url: string, label: string) => HTMLElement} Link */

const STATUSES = new Set(
  "open draft closed merged locked prerelease published upcoming success failure failed cancelled canceled skipped completed inProgress queued pending running waiting timedOut created manual scheduled preparing startupFailure actionRequired neutral stale".split(
    " ",
  ),
);

/** The status in words: the ones the desk knows in the person's language, the provider's own else. */
function statusWord(/** @type {string} */ status) {
  if (!status) return t("origin.status.unknown");
  const key = status.toLowerCase().replace(/[_ ]+([a-z])/g, (_, c) => c.toUpperCase());
  if (STATUSES.has(key)) return t(`origin.status.${key}`);
  const text = status.replaceAll("_", " ");
  return text[0]?.toUpperCase() + text.slice(1);
}

/** @param {string} status */
export function originStatus(status) {
  return h(
    "span.origin-status.desk-badge",
    null,
    h("span.desk-dot", { dataset: { tone: statusTone(status) }, "aria-hidden": "true" }),
    statusWord(status),
  );
}

/**
 * @param {import("./origin-model.js").Request[]} requests
 * @param {boolean} github
 * @param {Link} link
 * @param {(request: import("./origin-model.js").Request, children: import("./origin-model.js").Stack[], event: MouseEvent) => void} manage
 */
export function requestRows(requests, github, link, manage) {
  /** @param {import("./origin-model.js").Stack[]} stacks @param {number} depth @param {string} [parent] */
  function rows(stacks, depth, parent) {
    return h(
      "ul.origin-list",
      null,
      ...stacks.map(({ request, children }) => {
        const {
          number,
          title,
          url,
          state,
          source,
          sourceRepo,
          target,
          targetRepo,
          author,
          updated,
        } = request;
        const label = `${github ? "#" : "!"}${number}`;
        const fork = sourceRepo && sourceRepo !== targetRepo;
        return h(
          "li",
          null,
          h(
            "div.origin-row",
            null,
            h(
              "div.origin-row-text",
              null,
              h("div.origin-inline", null, originStatus(state), h("span.desk-muted", null, label)),
              link(url, title || label),
              h(
                "span.origin-branches",
                { title: fork && github ? sourceRepo : undefined },
                h("span", null, fork && github ? `${sourceRepo}:${source}` : source),
                h("span", { "aria-label": t("origin.mergesInto") }, "→"),
                h("span", null, target),
              ),
              h(
                "span.origin-inline.desk-muted",
                null,
                fork && !github ? t("origin.fork") : null,
                author,
                date(updated),
                parent ? t("origin.before", { parent }) : null,
              ),
            ),
            isOpen(request) || state === "Closed"
              ? manageButton(t("origin.manageRequest", { label }), (event) =>
                  manage(request, children, event),
                )
              : null,
          ),
          children.length
            ? h(
                "div.origin-children",
                { class: depth >= 2 ? "origin-deep" : undefined },
                rows(children, depth + 1, label),
              )
            : null,
        );
      }),
    );
  }
  return rows(stackRequests(requests), 0);
}

/** @param {import("./origin-model.js").Release[]} releases @param {Link} link
 * @param {(release: import("./origin-model.js").Release, event: MouseEvent) => void} manage */
export function releaseRows(releases, link, manage) {
  return h(
    "ul.origin-list",
    null,
    ...releases.map((release) =>
      h(
        "li.origin-row",
        null,
        h(
          "div.origin-row-text",
          null,
          link(release.url, release.name),
          h(
            "span.origin-inline.desk-muted",
            null,
            originStatus(release.state),
            h("code", null, release.tag),
            date(release.date),
          ),
        ),
        manageButton(t("origin.manageRelease", { tag: release.tag }), (event) =>
          manage(release, event),
        ),
      ),
    ),
  );
}

/**
 * @param {import("./origin-model.js").Run[]} runs
 * @param {Link} link
 * @param {(run: import("./origin-model.js").Run) => Promise<{ items: import("./origin-model.js").Job[], more: boolean }>} getJobs
 */
export function runRows(runs, link, getJobs) {
  return h(
    "ul.origin-list",
    null,
    ...runs.map((run) => {
      const detail = h("div.origin-jobs", { id: `origin-jobs-${run.id}`, hidden: true });
      let pinned = false;
      let hovered = false;
      let loaded = false;
      let pending = false;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const toggle = h(
        "button.desk-icon-btn.desk-btn-quiet.origin-manage",
        {
          type: "button",
          title: t("origin.showJobs"),
          "aria-label": t("origin.showJobsFor", { name: run.name, id: run.id }),
          "aria-expanded": "false",
          "aria-controls": detail.id,
          onClick: () => {
            pinned = !pinned;
            reveal(pinned);
          },
        },
        icon("chevronDown", 15),
      );
      function reveal(/** @type {boolean} */ visible) {
        clearTimeout(timer);
        detail.hidden = !visible;
        toggle.setAttribute("aria-expanded", String(visible));
        if (visible && !loaded && !pending) void load();
      }

      async function load() {
        pending = true;
        fill(
          detail,
          h(
            "p.origin-message",
            { role: "status" },
            h("span.desk-spinner"),
            t("origin.loadingJobs"),
          ),
        );
        try {
          const { items, more } = await getJobs(run);
          loaded = true;
          fill(
            detail,
            items.length
              ? h(
                  "ul.origin-list",
                  null,
                  ...items.map((job) =>
                    h(
                      "li.origin-job",
                      null,
                      h(
                        "div.origin-row-text",
                        null,
                        link(job.url, job.name),
                        h(
                          "span.origin-inline.desk-muted",
                          null,
                          job.stage,
                          duration(job.started, job.finished),
                        ),
                      ),
                      originStatus(job.status),
                    ),
                  ),
                )
              : h("p.origin-message.desk-muted", null, t("origin.noJobs")),
            more
              ? h("p.origin-message.desk-muted", null, link(run.url, t("origin.openRun")))
              : null,
          );
        } catch (error) {
          loaded = true;
          fill(
            detail,
            h("p.origin-message", { role: "alert" }, describe(error)),
            button({
              label: t("origin.retryJobs"),
              kind: "desk-btn-quiet",
              onClick: () => void load(),
            }),
          );
        } finally {
          pending = false;
        }
      }

      return h(
        "li.origin-run",
        {
          onKeydown: (/** @type {KeyboardEvent} */ event) => {
            if (event.key !== "Escape" || detail.hidden) return;
            event.stopPropagation();
            pinned = false;
            reveal(false);
            toggle.focus();
          },
          onMouseenter: () => {
            hovered = true;
            if (!pinned)
              timer = setTimeout(() => {
                if (detail.isConnected) reveal(true);
              }, 250);
          },
          onMouseleave: () => {
            hovered = false;
            clearTimeout(timer);
            if (!pinned && !detail.contains(detail.ownerDocument.activeElement)) reveal(false);
          },
          onFocusout: (/** @type {FocusEvent} */ event) => {
            if (
              !pinned &&
              !hovered &&
              !detail.contains(/** @type {Node | null} */ (event.relatedTarget))
            )
              reveal(false);
          },
        },
        h(
          "div.origin-row",
          null,
          h(
            "div.origin-row-text",
            null,
            h("div.origin-inline", null, originStatus(run.status), date(run.date)),
            link(run.url, run.name),
            h(
              "span.origin-inline.desk-muted",
              null,
              h("code", null, run.ref),
              run.sha ? h("code", null, run.sha.slice(0, 7)) : null,
            ),
          ),
          toggle,
        ),
        detail,
      );
    }),
  );
}

/** @param {string} label @param {(event: MouseEvent) => void} onClick */
function manageButton(label, onClick) {
  return h(
    "button.desk-icon-btn.desk-btn-quiet.origin-manage",
    {
      type: "button",
      "aria-label": label,
      title: label,
      "aria-haspopup": "menu",
      onClick,
    },
    icon("more", 16),
  );
}

/** @param {string} value */
function date(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const when = new Date(timestamp);
  return h(
    "time",
    { datetime: value, title: when.toLocaleString(lang()) },
    when.toLocaleDateString(lang(), { month: "short", day: "numeric", year: "numeric" }),
  );
}

/** @param {string} started @param {string} finished */
function duration(started, finished) {
  const seconds = Math.round((Date.parse(finished) - Date.parse(started)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
}
