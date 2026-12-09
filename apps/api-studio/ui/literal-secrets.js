// Secrets typed as they are into what is saved as files. A request, folder or collection is a
// plain file meant for Git, so a password, token or key typed into its auth, a secret header, a
// secret query pair, a body field or a variable would be committed with it. Before such a file is
// written (S.beforeWrite, once the collection is known), the person is asked, and offered to move
// each value into a secret variable of that collection's environment in use (or of a new "Local
// secrets" one made for them), kept in the desk and never in the files, leaving {{name}} in its
// place. Never into the globals: those fill into every collection's requests. An environment's
// variable whose name says secret is offered to be kept as a secret, too.

import { h } from "./dom.js";
import { literalSecrets, typed } from "./literals.js";
import { dialog } from "./menu.js";
import { uid } from "./model.js";
import { isSecretName } from "./secret-names.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 * @typedef {import("./collection-fs.js").Collection} Collection
 * @typedef {import("./literals.js").Literal} Literal
 */

/** @param {Studio} S */
export function installLiteralSecrets(S) {
  /**
   * The environment a collection's moved secrets go to: the one in use, else a new one made for
   * them (never one of that name from the collection's files, which could hold anything).
   * @param {Collection} coll
   */
  const target = async (coll) => {
    let env = S.envs.activeEnv(coll);
    if (!env) {
      const local = t("secrets.local");
      let name = local;
      for (let n = 2; coll.envs.some((e) => e.name === name); n++) name = `${local} ${n}`;
      env = await S.envs.create(coll, name, { vars: [] });
    }
    const fresh = S.collections.byPath(coll.path) ?? coll;
    if (!env) throw new Error(t("secrets.noEnv"));
    if (!S.envs.activeEnv(fresh)) await S.envs.use(fresh, env.name);
    const chosen = env;
    return {
      env: chosen,
      vars: S.envs.varsOf(fresh, chosen).map((/** @type {any} */ v) => ({ ...v })),
      write: (/** @type {any[]} */ vars) => S.envs.save(fresh, chosen, vars),
    };
  };

  /** An open tab of that environment learns the new secrets, so saving it later keeps them. @param {any} env @param {any[]} vars */
  const tellEnvTabs = (env, vars) => {
    for (const t of S.app.state.tabs) {
      if (t.kind !== "env" || t.ref?.path !== env.path) continue;
      const clean = !S.app.dirty(t);
      for (const v of vars)
        if (!t.req.vars.pre.some((/** @type {any} */ o) => o.key === v.key))
          t.req.vars.pre.push({ ...v });
      if (clean) t.saved = JSON.stringify(t.req);
    }
  };

  /** Move each literal into a secret variable and leave {{name}} behind. @param {Collection} coll @param {Literal[]} found */
  const move = async (coll, found) => {
    const to = await target(coll);
    for (const lit of found) {
      let name = lit.name;
      for (let n = 2; ; n++) {
        const same = to.vars.find((v) => v.key === name);
        if (!same) {
          to.vars.push({ id: uid("p"), on: true, key: name, value: lit.value, secret: true });
          break;
        }
        if (same.value === lit.value) {
          same.secret = true;
          break;
        }
        name = `${lit.name}${n}`;
      }
      lit.put(`{{${name}}}`);
    }
    await to.write(to.vars);
    tellEnvTabs(to.env, to.vars);
    // Every editor shows {{name}} now, so none writes the typed value back.
    S.app.emit("tab");
    S.app.emit("req", { field: "auth" });
    S.app.toast(t("secrets.moved", { count: found.length, name: to.env.name }), "ok");
  };

  /** @param {Tab} tab @param {string[]} labels @param {string} [env] the environment they would move to, when it is not the tab's own */
  const ask = (tab, labels, env) =>
    dialog({
      title: t("secrets.title"),
      className: "is-secrets",
      body: [
        h("p.as-dialog-text", null, t("secrets.found", { name: tab.req.name })),
        h("ul.as-dialog-list", null, ...labels.map((l) => h("li", null, l))),
        h(
          "p.as-dialog-text",
          null,
          env === undefined ? t("secrets.moveHere") : t("secrets.moveTo", { name: env }),
        ),
      ],
      actions: [
        { label: t("dialog.cancel"), value: () => "cancel" },
        { label: t("secrets.keep"), value: () => "keep" },
        { label: t("secrets.move"), kind: "desk-btn-primary", value: () => "move" },
      ],
    });

  const save = S.save;
  S.save = async (
    /** @type {Tab} */ tab,
    /** @type {import("./features-collections.js").SaveDestination | undefined} */ destination,
  ) => {
    if (tab.kind === "env") {
      const loose =
        tab.ref?.path === "globals"
          ? []
          : tab.req.vars.pre.filter(
              (/** @type {any} */ v) => !v.secret && isSecretName(v.key) && typed(v.value),
            );
      if (loose.length) {
        const answer = await ask(
          tab,
          loose.map((/** @type {any} */ v) => t("secrets.variable", { name: v.key })),
        );
        if (answer === undefined || answer === "cancel") return false;
        if (answer === "move") for (const v of loose) /** @type {any} */ (v).secret = true;
      }
      return save(tab, destination);
    }
    return save(tab, destination);
  };

  S.beforeWrite = async (
    /** @type {Tab} */ tab,
    /** @type {Collection} */ coll,
    /** @type {string} */ authDefault,
  ) => {
    const found = literalSecrets(tab.req, { authDefault });
    if (!found.length) return true;
    const answer = await ask(
      tab,
      found.map((l) => l.label),
      S.envs.activeEnv(coll)?.name ?? t("secrets.local"),
    );
    if (answer === undefined || answer === "cancel") return false;
    if (answer === "move") await move(coll, found);
    return true;
  };
}
