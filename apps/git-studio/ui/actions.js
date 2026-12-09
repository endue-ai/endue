// What the person's clicks do: each action reads what it needs from the app's state, asks when the
// step is hard to undo (discard, force push), runs the operation through app.act (said, then the
// repository read again), and offers the next step when git refuses (no upstream, no fast-forward).

import { createOps } from "./ops.js";
import { ask, confirm } from "./overlay.js";
import { describe, marked, t } from "./words.js";

/**
 * @typedef {import("./app.js").App} App
 * @typedef {import("./parse-status.js").FileChange} FileChange
 */

/** @param {App} app @param {HTMLElement} layer */
export function createActions(app, layer) {
  const ops = () => createOps(app.git, /** @type {string} */ (app.get().repo));
  const snap = () => /** @type {import("./repo.js").Snapshot} */ (app.get().snapshot);

  const actions = {
    ops,
    stage: (/** @type {string[]} */ paths) =>
      app.act(
        paths.length
          ? paths.length === 1
            ? t("done.stagedOne", { path: paths[0] ?? "" })
            : t("done.stagedMany", { count: paths.length })
          : t("done.stagedAll"),
        () => ops().stage(paths),
        { quiet: paths.length > 0 },
      ),
    unstage: (/** @type {string[]} */ paths) =>
      app.act(
        t("done.unstaged"),
        () => ops().unstage(paths, { born: snap().status.oid !== null }),
        {
          quiet: paths.length > 0,
        },
      ),

    /** Throw changes away after asking: untracked files are deleted. */
    async discard(/** @type {FileChange[]} */ files) {
      if (files.length === 0) return;
      const untracked = files.filter((f) => f.change === "?").map((f) => f.path);
      const tracked = files.filter((f) => f.change !== "?").map((f) => f.path);
      const one = files.length === 1 ? /** @type {FileChange} */ (files[0]) : null;
      const ok = await confirm(layer, {
        title: one ? t("discard.titleOne") : t("discard.titleMany", { count: files.length }),
        icon: "trash",
        danger: true,
        body: one
          ? marked(untracked.length ? "discard.oneUntracked" : "discard.one", { path: one.path })
          : marked(untracked.length ? "discard.allUntracked" : "discard.all", {}),
        confirm: t("discard.confirm"),
      });
      if (ok) await app.act(t("done.discarded"), () => ops().discard({ tracked, untracked }));
    },

    /** Commit the composer's draft; push after it when asked. Resolves whether it committed. */
    async commit(
      /** @type {{ message: string, amend: boolean, signOff: boolean, push: boolean }} */ draft,
    ) {
      let ok = false;
      await app.act(t(draft.amend ? "done.amended" : "done.committed"), async () => {
        const sha = await ops().commit({
          message: draft.message,
          amend: draft.amend,
          signOff: draft.signOff,
        });
        ok = true;
        app.set({ selected: sha });
      });
      if (ok && draft.push) await actions.push();
      return ok;
    },
    amendMessage: async (/** @type {boolean} */ on) =>
      on
        ? ops()
            .lastMessage()
            .catch(() => null)
        : null,

    fetch: () => app.act(t("done.fetchedAll"), () => ops().fetch()),

    /** Pull fast-forward; when the branches went apart, ask how to bring them together. */
    async pull() {
      const s = snap().status;
      if (!s.upstream) return app.say(t("pull.noUpstream"), "danger");
      try {
        await ops().pull({ mode: "ff" });
        app.say(t("done.pulledFrom", { upstream: s.upstream }), "success");
        await app.refresh();
        return;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (!/fast-forward|diverg/i.test(text)) {
          app.say(describe(error), "danger");
          await app.refresh();
          return;
        }
      }
      const answer = await ask(layer, {
        title: t("pull.apartTitle"),
        icon: "merge",
        body: marked("pull.apartBody", { branch: s.branch ?? "HEAD", upstream: s.upstream }),
        fields: [
          {
            name: "mode",
            label: t("pull.how"),
            kind: "select",
            value: "rebase",
            options: [
              { value: "rebase", label: t("pull.rebase") },
              { value: "merge", label: t("pull.merge") },
            ],
          },
        ],
        confirm: t("tool.pull"),
      });
      if (answer)
        await app.act(t("done.pulled"), () =>
          ops().pull({ mode: /** @type {"rebase" | "merge"} */ (answer.mode) }),
        );
    },

    /** Push; without an upstream ask where to, and when the remote moved offer a force with lease. */
    async push() {
      const s = snap().status;
      if (!s.branch) return app.say(t("push.needBranch"), "danger");
      if (!s.upstream) {
        const remotes = snap().remotes;
        if (remotes.length === 0) return app.say(t("push.noRemote"), "danger");
        const answer = await ask(layer, {
          title: t("push.newTitle"),
          icon: "push",
          body: marked("push.newBody", { branch: s.branch }),
          fields: [
            {
              name: "remote",
              label: t("push.remote"),
              kind: "select",
              value: remotes[0]?.name,
              options: remotes.map((r) => ({ value: r.name, label: `${r.name} — ${r.url}` })),
            },
          ],
          confirm: t("push.confirm"),
        });
        if (!answer) return;
        await app.act(t("done.pushedTo", { branch: s.branch, remote: String(answer.remote) }), () =>
          ops().push({ remote: String(answer.remote), branch: s.branch ?? "", setUpstream: true }),
        );
        return;
      }
      try {
        await ops().push();
        app.say(t("done.pushed", { upstream: s.upstream }), "success");
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (!/rejected|non-fast-forward|fetch first/i.test(text))
          app.say(describe(error), "danger");
        else {
          const force = await confirm(layer, {
            title: t("push.rejectedTitle"),
            icon: "alert",
            danger: true,
            body: marked("push.rejectedBody", { upstream: s.upstream, flag: "--force-with-lease" }),
            confirm: t("push.force"),
            cancel: t("push.keep"),
          });
          if (force) await app.act(t("done.forced"), () => ops().push({ force: true }));
        }
      }
      await app.refresh();
    },

    /** Stash every change after asking for a name. */
    async stash() {
      const answer = await ask(layer, {
        title: t("stash.title"),
        icon: "stash",
        fields: [
          { name: "message", label: t("field.name"), placeholder: t("stash.what"), value: "" },
          { name: "untracked", label: t("stash.untracked"), kind: "check", value: true },
          { name: "keep", label: t("stash.keepIndex"), kind: "check", value: false },
        ],
        confirm: t("tool.stash"),
      });
      if (answer)
        await app.act(t("done.stashed"), () =>
          ops().stashPush({
            message: String(answer.message || ""),
            untracked: answer.untracked === true,
            keepIndex: answer.keep === true,
          }),
        );
    },
    pop: (index = 0) => {
      if (snap().stashes.length === 0) return app.say(t("stash.none"));
      return app.act(t("done.popped"), () => ops().stashPop(index));
    },
    apply: (index = 0) => app.act(t("done.applied"), () => ops().stashApply(index)),
    async dropStash(/** @type {import("./parse.js").Stash} */ stash) {
      const ok = await confirm(layer, {
        title: t("stash.dropTitle"),
        icon: "trash",
        danger: true,
        body: marked("stash.dropBody", { name: stash.name }, { message: stash.message }),
        confirm: t("dialog.drop"),
      });
      if (ok) await app.act(t("done.dropped"), () => ops().stashDrop(stash.index));
    },

    /** Switch to a branch; a remote one switches to its local branch, made to track it if needed. */
    checkout(/** @type {import("./parse.js").Ref} */ ref) {
      const local = ref.kind === "remote" ? ref.name.replace(/^[^/]+\//, "") : ref.name;
      const hasLocal =
        ref.kind === "remote" && snap().refs.some((r) => r.kind === "head" && r.name === local);
      const spec = hasLocal
        ? { ref: local }
        : { ref: ref.name, remote: ref.kind === "remote", detach: ref.kind === "tag" };
      return app.act(
        ref.kind === "tag"
          ? t("done.checkedOut", { name: ref.name })
          : t("done.switched", { name: local }),
        () => ops().checkout(spec),
      );
    },

    /**
     * Stage, unstage or (after asking) discard a hunk or lines: a patch on git apply's stdin.
     * `lines` counts the marked lines; 0 is the whole hunk.
     */
    async patch(
      /** @type {string} */ patch,
      /** @type {"stage" | "unstage" | "discard"} */ op,
      lines = 0,
    ) {
      if (op === "discard") {
        const ok = await confirm(layer, {
          title: lines ? t("patch.discardLines", { count: lines }) : t("patch.discardHunk"),
          icon: "trash",
          danger: true,
          body: t("patch.discardBody"),
          confirm: t("discard.confirm"),
        });
        if (!ok) return;
      }
      const done = op === "stage" ? "staged" : op === "unstage" ? "unstaged" : "discarded";
      await app.act(lines ? t(`done.${done}Lines`, { count: lines }) : t(`done.${done}Hunk`), () =>
        ops().applyPatch(patch, { cached: op !== "discard", reverse: op !== "stage" }),
      );
    },
  };
  return actions;
}

/** @typedef {ReturnType<typeof createActions>} Actions */
