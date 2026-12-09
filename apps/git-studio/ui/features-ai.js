// The AI features on the studio's hooks: the commit message from the staged changes, a commit
// explained in the right panel, a conflict resolved from both sides, and a branch described as a
// pull request. Each says plainly when the brain can't be asked or doesn't answer.

import {
  BRANCH_TOOL,
  branchPrompt,
  COMMIT_TOOL,
  commitPrompt,
  createAsker,
  EXPLAIN_TOOL,
  explainPrompt,
  RESOLVE_TOOL,
  resolvePrompt,
  text,
} from "./ai.js";
import { h, icon } from "./dom.js";
import { masked } from "./masked.js";
import { ask } from "./overlay.js";
import { describe, lang, Said, t } from "./words.js";

/**
 * @typedef {{ state: "asking" } | { state: "done", summary: string, points: string[], risk: string, riskReason: string }
 *   | { state: "failed", error: unknown }} Explanation
 */

/** `low risk`, in the person's language. */
const riskWord = (/** @type {string} */ risk) =>
  risk === "low" || risk === "medium" || risk === "high"
    ? t(`ai.risk${risk[0]?.toUpperCase()}${risk.slice(1)}`)
    : t("ai.riskOther", { risk });

/**
 * @param {ReturnType<typeof import("./studio.js").createStudio>} studio
 * @param {Pick<import("@endue-ai/app-sdk").AppBridge, "call" | "onEvent">} bridge
 * @param {{ labels(): { ours: string, theirs: string } }} conflictLabels
 */
export function installAi(studio, bridge, conflictLabels) {
  const { app, extra, layer } = studio;
  const asker = createAsker(bridge);
  const git = (/** @type {string[]} */ args) =>
    app.git.run(args, { cwd: /** @type {string} */ (app.get().repo) }).then((o) => o.stdout);
  const fail = (/** @type {unknown} */ error) => {
    app.say(describe(error), "danger");
    return null;
  };
  /** @type {Map<string, Explanation>} */
  const explained = new Map();

  extra.writeMessage = async () => {
    const s = app.get().snapshot;
    if (!s?.status.staged.length) {
      app.say(t("ai.stageFirst"));
      return null;
    }
    app.say(t("ai.writing"));
    try {
      const [diff, stat, recent] = await Promise.all([
        git(["diff", "--cached", "--no-color", "--no-ext-diff", "--no-textconv", "-U2"]),
        git(["diff", "--cached", "--stat=100"]),
        git(["log", "-12", "--format=%s"]).catch(() => ""),
      ]);
      const answer = await asker.ask(
        commitPrompt({
          diff: masked(diff),
          stat,
          branch: s.status.branch,
          recent: recent.split("\n").filter(Boolean),
        }),
        COMMIT_TOOL,
      );
      const summary = text(answer?.summary);
      if (!summary) throw new Said("noMessage", "The brain answered without a message.");
      app.say(t("ai.written"), "success");
      const body = text(answer?.body);
      return body ? `${summary}\n\n${body}` : summary;
    } catch (error) {
      return fail(error);
    }
  };

  extra.explain = (sha) => {
    if (!sha) return;
    if (app.get().selected !== sha) void app.select(sha);
    if (explained.get(sha)?.state === "done") return;
    explained.set(sha, { state: "asking" });
    studio.detail.draw();
    void (async () => {
      try {
        const [message, show] = await Promise.all([
          git(["show", "-s", "--format=%B", sha]),
          git([
            "show",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--stat=100",
            "--patch",
            "-U2",
            "--format=",
            sha,
          ]),
        ]);
        const author = app.get().snapshot?.commits.find((c) => c.sha === sha)?.author ?? "";
        const answer = await asker.ask(
          explainPrompt({ message, author, show: masked(show), language: lang() }),
          EXPLAIN_TOOL,
        );
        if (!answer) throw new Said("noExplanation", "The brain answered without an explanation.");
        const points = Array.isArray(answer.points) ? answer.points.map(text).filter(Boolean) : [];
        explained.set(sha, {
          state: "done",
          summary: text(answer.summary),
          points,
          risk: text(answer.risk) || "low",
          riskReason: text(answer.riskReason),
        });
      } catch (error) {
        explained.set(sha, { state: "failed", error });
      }
      studio.detail.draw();
    })();
  };

  /** The card the commit panel shows for `sha` while it is explained, or after. */
  extra.aiCard = (/** @type {string} */ sha) => {
    const e = explained.get(sha);
    if (!e) return null;
    const head = h(
      "div.ai-head",
      null,
      icon("sparkle", 14),
      h("span", null, t("ai.explained")),
      h("span.desk-bar-spacer"),
      e.state === "done"
        ? h("span.ai-risk", { class: `is-${e.risk}`, title: e.riskReason }, riskWord(e.risk))
        : null,
      h(
        "button.desk-icon-btn.mini-icon",
        {
          type: "button",
          title: t("ai.close"),
          "aria-label": t("ai.closeLabel"),
          onClick: () => {
            explained.delete(sha);
            studio.detail.draw();
          },
        },
        icon("x", 12),
      ),
    );
    if (e.state === "asking")
      return h("div.ai-card.is-asking", null, head, h("div.ai-shimmer"), h("div.ai-shimmer.short"));
    if (e.state === "failed")
      return h("div.ai-card.is-failed", null, head, h("p", null, describe(e.error)));
    return h(
      "div.ai-card",
      null,
      head,
      h("p.ai-summary", null, e.summary),
      e.points.length ? h("ul.ai-points", null, ...e.points.map((p) => h("li", null, p))) : null,
      e.riskReason ? h("p.ai-reason", null, e.riskReason) : null,
    );
  };

  /** A suggestion for one conflict, from both sides and the lines around it. */
  extra.resolveWithAi = async (
    /** @type {import("./conflict.js").ConflictFile} */ file,
    /** @type {import("./conflict.js").ConflictChunk} */ chunk,
  ) => {
    const at = file.chunks.indexOf(chunk);
    const near = (/** @type {number} */ i, /** @type {boolean} */ end) => {
      const c = file.chunks[i];
      if (c?.kind !== "same") return [];
      return end ? c.lines.slice(-12) : c.lines.slice(0, 12);
    };
    app.say(t("ai.resolving", { n: chunk.index + 1 }));
    try {
      const answer = await asker.ask(
        resolvePrompt({
          path: file.path,
          before: near(at - 1, true),
          after: near(at + 1, false),
          ours: chunk.ours,
          base: chunk.base,
          theirs: chunk.theirs,
          labels: conflictLabels.labels(),
          language: lang(),
        }),
        RESOLVE_TOOL,
      );
      if (!answer || !Array.isArray(answer.lines))
        throw new Said("noLines", "The brain answered without lines.");
      app.say(text(answer.reasoning) || t("ai.suggested"), "success");
      return answer.lines.map((l) => (typeof l === "string" ? l : String(l)));
    } catch (error) {
      return fail(error);
    }
  };

  /** The current branch as a pull request against the main line, in a dialog to copy from. */
  extra.describeBranch = async () => {
    const s = app.get().snapshot;
    const branch = s?.status.branch;
    if (!s || !branch) return app.say(t("ai.needBranch"));
    const names = new Set(s.refs.map((r) => r.name));
    const base = [
      "origin/main",
      "main",
      "origin/master",
      "master",
      "origin/develop",
      "develop",
    ].find((n) => names.has(n) && n !== branch && n !== s.status.upstream);
    if (!base) return app.say(t("ai.noBase"));
    app.say(t("ai.describing", { branch, base }));
    try {
      const range = `${base}...HEAD`;
      const [log, stat, diff] = await Promise.all([
        git(["log", "--no-merges", "--format=- %s (%an)", `${base}..HEAD`]),
        git(["diff", "--stat=100", range]),
        git(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U2", range]),
      ]);
      if (!log.trim()) return app.say(t("ai.noCommits", { branch, base }));
      const answer = await asker.ask(
        branchPrompt({ branch, base, log, stat, diff: masked(diff), language: lang() }),
        BRANCH_TOOL,
      );
      if (!answer) throw new Said("noDescription", "The brain answered without a description.");
      const values = await ask(layer, {
        title: t("ai.prTitle", { branch, base }),
        icon: "sparkle",
        body: t("ai.prBody", { count: log.trim().split("\n").length }),
        fields: [
          { name: "title", label: t("origin.title"), value: text(answer.title) },
          {
            name: "body",
            label: t("origin.description"),
            kind: "textarea",
            value: text(answer.body),
          },
        ],
        confirm: t("ai.copy"),
      });
      if (values) {
        await navigator.clipboard?.writeText(`${values.title}\n\n${values.body}`).catch(() => {});
        app.say(t("ai.copied"), "success");
      }
    } catch (error) {
      fail(error);
    }
  };

  return { asker };
}
