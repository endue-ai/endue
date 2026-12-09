// The history actions a person starts from a menu, a drag or the toolbar: each asks what it needs
// (a name, a mode, a yes for what rewrites or deletes), runs through app.act, and says what happens
// next when git stops half way (conflicts) or refuses (a branch that is not merged).

import { createUndoActions } from "./actions-undo.js";
import { shortSha } from "./format.js";
import { createHistoryOps } from "./ops-history.js";
import { ask, confirm } from "./overlay.js";
import { describe, marked, operationName, t } from "./words.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./parse.js").Ref} Ref
 */

/** @param {App} app @param {HTMLElement} layer */
export function createHistoryActions(app, layer) {
  const ops = () => createHistoryOps(app.git, /** @type {string} */ (app.get().repo));
  const snap = () => /** @type {import("./repo.js").Snapshot} */ (app.get().snapshot);
  const current = () => snap().status.branch;
  const messageOf = describe;

  /** Run an operation that may stop on conflicts; say so plainly when it does. */
  async function mayConflict(
    /** @type {string} */ done,
    /** @type {() => Promise<unknown>} */ work,
  ) {
    /** @type {unknown} */
    let failure = null;
    try {
      await work();
    } catch (error) {
      failure = error;
    }
    await app.refresh();
    // git says CONFLICT on stdout, so the repository's state is what tells.
    const stopped = (snap().status.conflicts.length ?? 0) > 0;
    if (stopped) app.say(t("done.stopped"), "danger");
    else if (failure) app.say(messageOf(failure), "danger");
    else app.say(done, "success");
  }

  const actions = {
    ops,
    /** A new branch at `sha` (the selection, or HEAD), switched to unless asked not to. */
    async createBranch(/** @type {string | null} */ sha = null) {
      const start = sha ?? snap().status.oid ?? "HEAD";
      const answer = await ask(layer, {
        title: t("branch.createTitle"),
        icon: "branch",
        body: marked("branch.from", { start: shortSha(start) }),
        fields: [
          { name: "name", label: t("field.name"), placeholder: "feature/my-change", mono: true },
          { name: "checkout", label: t("branch.switchTo"), kind: "check", value: true },
        ],
        confirm: t("branch.create"),
        check: (v) => (String(v.name).trim() === "" ? t("branch.needName") : null),
      });
      if (!answer) return;
      const name = String(answer.name).trim().replace(/\s+/g, "-");
      if (!(await ops().validBranch(name))) return app.say(t("branch.invalid", { name }), "danger");
      await app.act(t("done.created", { name }), () =>
        ops().createBranch(name, start, { checkout: answer.checkout === true }),
      );
    },

    async renameBranch(/** @type {Ref} */ ref) {
      const answer = await ask(layer, {
        title: t("branch.renameTitle"),
        icon: "edit",
        fields: [{ name: "name", label: t("branch.newName"), value: ref.name, mono: true }],
        confirm: t("branch.rename"),
      });
      const name = String(answer?.name ?? "").trim();
      if (!answer || !name || name === ref.name) return;
      if (!(await ops().validBranch(name))) return app.say(t("branch.invalid", { name }), "danger");
      await app.act(t("done.renamed", { from: ref.name, to: name }), () =>
        ops().renameBranch(ref.name, name),
      );
    },

    /** Delete a local branch; when git says it is not merged, ask again before forcing. */
    async deleteBranch(/** @type {Ref} */ ref) {
      if (ref.current) return app.say(t("branch.deleteCurrent"), "danger");
      const ok = await confirm(layer, {
        title: t("branch.deleteTitle"),
        icon: "trash",
        danger: true,
        body: marked("branch.deleteBody", { name: ref.name }),
        confirm: t("dialog.delete"),
      });
      if (!ok) return;
      try {
        await ops().deleteBranch(ref.name);
        app.say(t("done.deleted", { name: ref.name }), "success");
      } catch (error) {
        if (!/not fully merged/i.test(messageOf(error))) app.say(messageOf(error), "danger");
        else if (
          await confirm(layer, {
            title: t("branch.unmergedTitle"),
            icon: "alert",
            danger: true,
            body: marked("branch.unmergedBody", { name: ref.name }),
            confirm: t("branch.deleteAnyway"),
          })
        )
          await ops()
            .deleteBranch(ref.name, { force: true })
            .then(
              () => app.say(t("done.deleted", { name: ref.name }), "success"),
              (e) => app.say(messageOf(e), "danger"),
            );
      }
      await app.refresh();
    },

    async deleteRemoteBranch(/** @type {Ref} */ ref) {
      const remote = ref.remote ?? "origin";
      const branch = ref.name.slice(remote.length + 1);
      const ok = await confirm(layer, {
        title: t("remote.deleteTitle"),
        icon: "cloud",
        danger: true,
        body: marked("remote.deleteBody", { branch, remote }),
        confirm: t("remote.deleteConfirm"),
      });
      if (ok)
        await app.act(t("done.deleted", { name: ref.name }), () =>
          ops().deleteRemoteBranch(remote, branch),
        );
    },

    async setUpstream(/** @type {Ref} */ ref) {
      const remotes = snap().refs.filter((r) => r.kind === "remote");
      if (remotes.length === 0) return app.say(t("upstream.none"), "danger");
      const answer = await ask(layer, {
        title: t("upstream.title"),
        icon: "cloud",
        fields: [
          {
            name: "upstream",
            label: t("upstream.label", { name: ref.name }),
            kind: "select",
            value: ref.upstream ?? `origin/${ref.name}`,
            options: remotes.map((r) => ({ value: r.name, label: r.name })),
          },
        ],
        confirm: t("upstream.confirm"),
      });
      if (answer)
        await app.act(t("done.tracks", { name: ref.name, upstream: String(answer.upstream) }), () =>
          ops().setUpstream(ref.name, String(answer.upstream)),
        );
    },

    async createTag(/** @type {string} */ sha) {
      const answer = await ask(layer, {
        title: t("tag.createTitle"),
        icon: "tag",
        body: marked("tag.on", { sha: shortSha(sha) }),
        fields: [
          { name: "name", label: t("field.name"), placeholder: "v1.2.0", mono: true },
          { name: "message", label: t("tag.message"), placeholder: t("field.optional") },
        ],
        confirm: t("tag.create"),
        check: (v) => (String(v.name).trim() === "" ? t("tag.needName") : null),
      });
      if (answer)
        await app.act(t("done.tagged", { name: String(answer.name) }), () =>
          ops().createTag(String(answer.name).trim(), sha, String(answer.message ?? "")),
        );
    },
    async deleteTag(/** @type {Ref} */ ref) {
      const ok = await confirm(layer, {
        title: t("tag.deleteTitle"),
        icon: "trash",
        danger: true,
        body: marked("tag.deleteBody", { name: ref.name }),
        confirm: t("dialog.delete"),
      });
      if (ok)
        await app.act(t("done.tagDeleted", { name: ref.name }), () => ops().deleteTag(ref.name));
    },
    pushTag: (/** @type {Ref} */ ref) =>
      app.act(t("done.pushedRef", { name: ref.name }), () =>
        ops().pushTag(snap().remotes[0]?.name ?? "origin", ref.name),
      ),

    /** Merge `ref` into the current branch, asking how. */
    async merge(/** @type {string} */ ref) {
      const into = current();
      if (!into) return app.say(t("merge.needBranch"), "danger");
      const answer = await ask(layer, {
        title: t("merge.title", { branch: into }),
        icon: "merge",
        body: marked("merge.body", { ref, into }),
        fields: [
          {
            name: "mode",
            label: t("merge.how"),
            kind: "select",
            value: "auto",
            options: [
              { value: "auto", label: t("merge.auto") },
              { value: "no-ff", label: t("merge.noFf") },
              { value: "ff-only", label: t("merge.ffOnly") },
              { value: "squash", label: t("merge.squash") },
            ],
          },
        ],
        confirm: t("merge.confirm"),
      });
      if (answer)
        await mayConflict(t("done.merged", { ref, into }), () =>
          ops().merge(ref, { mode: /** @type {"auto"} */ (answer.mode) }),
        );
    },

    async rebase(/** @type {string} */ onto) {
      const branch = current();
      if (!branch) return app.say(t("rebase.needBranch"), "danger");
      const ok = await confirm(layer, {
        title: t("rebase.title", { branch }),
        icon: "branch",
        body: marked("rebase.body", { branch, onto }),
        confirm: t("rebase.confirm"),
      });
      if (ok) await mayConflict(t("done.rebased", { branch, onto }), () => ops().rebase(onto));
    },

    async cherryPick(
      /** @type {import("./repo.js").CommitDetail | import("./parse.js").Commit} */ commit,
    ) {
      const mainline = commit.parents.length > 1 ? 1 : 0;
      await mayConflict(t("done.cherryPicked", { sha: shortSha(commit.sha) }), () =>
        ops().cherryPick(commit.sha, { mainline }),
      );
    },
    async revert(
      /** @type {import("./repo.js").CommitDetail | import("./parse.js").Commit} */ commit,
    ) {
      const ok = await confirm(layer, {
        title: t("revert.title"),
        icon: "revert",
        body: marked("revert.body", { sha: shortSha(commit.sha), branch: current() ?? "HEAD" }),
        confirm: t("menu.revert"),
      });
      if (ok)
        await mayConflict(t("done.reverted", { sha: shortSha(commit.sha) }), () =>
          ops().revert(commit.sha, { mainline: commit.parents.length > 1 ? 1 : 0 }),
        );
    },

    /** Move the current branch to `sha`; hard says what it throws away. */
    async reset(/** @type {string} */ sha, /** @type {"soft" | "mixed" | "hard"} */ mode) {
      const branch = current() ?? "HEAD";
      const ok = await confirm(layer, {
        title: t("reset.title", { branch, mode }),
        icon: "reset",
        danger: mode === "hard",
        body: marked(`reset.${mode}`, { branch, sha: shortSha(sha) }),
        confirm: t("reset.confirm", { mode }),
      });
      if (ok)
        await app.act(t("done.reset", { branch, sha: shortSha(sha) }), () =>
          ops().reset(sha, mode),
        );
    },

    /** Continue, skip or abort the operation in progress. */
    async proceed(/** @type {"continue" | "skip" | "abort"} */ how) {
      const op = snap().operation;
      if (!op) return;
      if (
        how === "abort" &&
        !(await confirm(layer, {
          title: t("abort.title", { operation: operationName(op) }),
          icon: "x",
          danger: true,
          body: t("abort.body"),
          confirm: t("banner.abort"),
        }))
      )
        return;
      await mayConflict(
        t(how === "abort" ? "done.aborted" : how === "skip" ? "done.skipped" : "done.continued", {
          operation: operationName(op),
        }),
        () => ops().proceed(op, how),
      );
    },

    ...createUndoActions(app, layer),
  };
  return actions;
}

/** @typedef {ReturnType<typeof createHistoryActions>} HistoryActions */
