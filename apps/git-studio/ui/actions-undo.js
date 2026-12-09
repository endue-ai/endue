// Reflog recovery shared by the keyboard and command registry.
import { shortSha } from "./format.js";
import { createHistoryOps } from "./ops-history.js";
import { confirm } from "./overlay.js";
import { marked, Said, t } from "./words.js";

/** @param {import("./app.js").App} app @param {HTMLElement} layer */
export function createUndoActions(app, layer) {
  /** @type {Map<string, { before: string, after: string }[]>} */
  const stack = new Map();
  const checkIndex = async (/** @type {string} */ cwd) => {
    const staged = await app.git.run(["diff", "--cached", "--quiet", "--"], { cwd, ok: [1] });
    if (staged.code !== 0)
      throw new Said("stagedMove", "Unstage or commit the staged changes before moving HEAD.");
  };
  const stackKey = async (/** @type {string} */ cwd) => {
    const ref = await app.git.run(["symbolic-ref", "--quiet", "HEAD"], { cwd, ok: [1] });
    return `${cwd}\0${ref.stdout.trim()}`;
  };

  return {
    async undo({ agent = false } = {}) {
      const cwd = app.get().repo;
      if (!cwd) throw new Error("No repository is open in Git Studio.");
      const ops = createHistoryOps(app.git, cwd);
      const [now, before] = await ops.reflog(2).catch(() => []);
      if (!now || !before) {
        if (agent) throw new Error("Nothing to undo.");
        return app.say(t("undo.nothing"));
      }
      const moved = /^checkout: moving from (\S+) to (\S+)$/.exec(now.message);
      const back = moved?.[1];
      if (
        !agent &&
        !(await confirm(layer, {
          title: t(back ? "undo.switchTitle" : "undo.title"),
          icon: "undo",
          body: back
            ? marked("undo.switchBody", { branch: back })
            : marked("undo.body", { message: now.message, sha: shortSha(before.sha) }),
          confirm: t("tool.undo"),
        }))
      )
        return;
      return app.act(
        back ? t("done.switchedBack", { branch: back }) : t("done.undid", { message: now.message }),
        async () => {
          const [current, previous] = await ops.reflog(2);
          if (
            app.get().repo !== cwd ||
            current?.sha !== now.sha ||
            current.message !== now.message ||
            previous?.sha !== before.sha
          )
            throw new Said("reflogChanged", "The repository's reflog changed.");
          if (back) {
            await ops.switchTo(back);
            const { stdout } = await app.git.run(["rev-parse", "HEAD"], { cwd });
            return { head: stdout.trim() };
          }
          await checkIndex(cwd);
          const key = await stackKey(cwd);
          await ops.reset(before.sha, "keep");
          const entries = stack.get(key) ?? [];
          entries.push({ before: before.sha, after: now.sha });
          stack.set(key, entries);
          return { head: before.sha };
        },
        { propagate: agent },
      );
    },
    async redo({ agent = false } = {}) {
      const cwd = app.get().repo;
      if (!cwd) throw new Error("No repository is open in Git Studio.");
      const entries = stack.get(await stackKey(cwd));
      const entry = entries?.at(-1);
      if (!entry) {
        if (agent) throw new Error("Nothing to redo.");
        return app.say(t("redo.nothing"));
      }
      return app.act(
        t("done.redid", { sha: shortSha(entry.after) }),
        async () => {
          const { stdout } = await app.git.run(["rev-parse", "HEAD"], { cwd });
          if (stdout.trim() !== entry.before) throw new Said("headMoved", "HEAD moved after Undo.");
          await checkIndex(cwd);
          await createHistoryOps(app.git, cwd).reset(entry.after, "keep");
          entries?.pop();
          return { head: entry.after };
        },
        { propagate: agent },
      );
    },
  };
}
