// Write a Dockerfile: pick the platform and answer a few questions (port, what starts, a user that
// is not root, a health check, a compose.yaml with a database or a cache); the files show as they
// are made; save them into a folder (asked before replacing a file there) and build it from there,
// or have AI tailor them to what the project says it is.

import { button, h, icon } from "./dom.js";
import { errorText } from "./errors.js";
import { check, field, input, select } from "./form.js";
import { filesFor, PLATFORMS, scaffoldFor } from "./templates.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App @typedef {import("./templates.js").Platform} Platform */

/** Write files into a folder through the desk's fs grant for that folder alone; asks before replacing. */
export async function saveFiles(
  /** @type {App} */ app,
  /** @type {string} */ folder,
  /** @type {Array<[string, string]>} */ files,
) {
  if (!folder.startsWith("/") || folder.includes("\0")) throw new Error(t("scaffold.wholePath"));
  const dir = folder.replace(/\/+$/, "");
  const read = { permission: "fs:read", paths: [`${dir}/**`] };
  const write = { permission: "fs:write", paths: [`${dir}/**`] };
  const call = async (
    /** @type {string} */ method,
    /** @type {any} */ params,
    /** @type {any} */ scope,
  ) => {
    try {
      return await app.ctx.bridge.call(method, { ...params, scope });
    } catch (error) {
      if (/** @type {any} */ (error)?.code !== "permission_denied") throw error;
      const answer = await app.ctx.bridge.call("perm.request", {
        permission: scope,
        reason: t("scaffold.reason", { dir }),
      });
      if (!answer?.granted) throw new Error(t("scaffold.notAllowed", { dir }));
      return app.ctx.bridge.call(method, { ...params, scope });
    }
  };
  const there = [];
  for (const [name] of files) {
    const found = await call("fs.stat", { path: `${dir}/${name}` }, read).catch(() => null);
    if (found) there.push(name);
  }
  if (there.length) {
    const yes = await app.overlay.confirm({
      title: t("scaffold.replaceTitle", { files: there.join(", ") }),
      text: t("scaffold.replaceText", { dir, count: there.length }),
      ok: t("scaffold.replace"),
      danger: true,
    });
    if (!yes) return false;
  }
  for (const [name, content] of files)
    await call(
      "fs.write",
      { path: `${dir}/${name}`, content, encoding: "utf8", createDirs: true },
      write,
    );
  return true;
}

/** @param {App} app */
export function openScaffoldDialog(app) {
  const o = scaffoldFor("node");
  let folder = "";
  let tab = "Dockerfile";
  /** Files AI tailored, shown until an option changes. @type {Array<[string, string]> | null} */
  let custom = null;
  const current = () => custom ?? filesFor(o);
  const tabs = h("nav.desk-tabs.file-tabs", { role: "tablist" });
  const code = h("pre.code.scaffold-code");
  const entry = input({
    value: o.entry,
    mono: true,
    label: t("scaffold.starts"),
    onInput: (v) => {
      o.entry = v;
      changed();
    },
  });
  const entryHint = h("small.field-hint", null, t(PLATFORMS[o.platform].hint));
  const port = input({
    value: String(o.port),
    mono: true,
    label: t("scaffold.port"),
    onInput: (v) => {
      o.port = Number(v) || 0;
      changed();
    },
  });
  const version = input({
    value: o.version,
    mono: true,
    label: t("scaffold.version"),
    onInput: (v) => {
      o.version = v;
      changed();
    },
  });

  const draw = () => {
    const files = current();
    if (!files.some(([n]) => n === tab)) tab = "Dockerfile";
    tabs.replaceChildren(
      ...files.map(([name]) =>
        h(
          "button.desk-tab",
          {
            type: "button",
            role: "tab",
            "aria-selected": name === tab ? "true" : "false",
            onClick: () => {
              tab = name;
              draw();
            },
          },
          icon("file", 13),
          name,
        ),
      ),
    );
    const text = files.find(([n]) => n === tab)?.[1] ?? "";
    code.replaceChildren(
      ...text
        .trimEnd()
        .split("\n")
        .map((l, i) =>
          h("div.code-line", null, h("span.ln", null, String(i + 1)), h("span", null, l)),
        ),
    );
  };

  const changed = () => {
    custom = null;
    draw();
  };

  const platform = (/** @type {Platform} */ id) => {
    Object.assign(o, scaffoldFor(id, o.name), { compose: o.compose, db: o.db, cache: o.cache });
    entry.value = o.entry;
    port.value = String(o.port);
    version.value = o.version;
    entryHint.textContent = t(PLATFORMS[id].hint);
    for (const b of choices.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(/** @type {HTMLElement} */ (b).dataset.id === id));
    changed();
  };
  const choices = h(
    "div.platforms",
    null,
    Object.entries(PLATFORMS).map(([id, p]) =>
      h(
        "button.desk-btn.desk-btn-quiet.platform",
        {
          type: "button",
          dataset: { id },
          "aria-pressed": String(id === o.platform),
          onClick: () => platform(/** @type {Platform} */ (id)),
        },
        p.label.startsWith("templates.") ? t(p.label) : p.label,
      ),
    ),
  );

  const save = button({
    label: t("scaffold.save"),
    icon: "download",
    kind: "desk-btn-primary",
    onClick: async () => {
      try {
        if (!(await saveFiles(app, folder.trim(), current()))) return;
        app.toast(
          t("scaffold.wrote", {
            files: current()
              .map(([n]) => n)
              .join(", "),
            folder,
          }),
          "success",
        );
        save.replaceWith(
          button({
            label: t("scaffold.buildIt"),
            icon: "build",
            kind: "desk-btn-primary",
            onClick: () => {
              dialog.close();
              app.dialogs.build({
                context: folder.trim().replace(/\/+$/, ""),
                tag: `${o.name}:dev`,
              });
            },
          }),
        );
      } catch (error) {
        app.toast(errorText(error), "danger");
      }
    },
  });

  const body = h(
    "div.scaffold",
    null,
    h(
      "div.scaffold-form",
      null,
      h("span.field-label", null, t("build.platform")),
      choices,
      h(
        "div.form-grid",
        null,
        field(
          t("scaffold.serviceName"),
          input({
            value: o.name,
            label: t("scaffold.serviceName"),
            onInput: (v) => {
              o.name = v.trim() || "app";
              changed();
            },
          }),
        ),
        field(t("scaffold.version"), version),
        h("label.field", null, h("span.field-label", null, t("scaffold.starts")), entry, entryHint),
        field(t("scaffold.port"), port),
      ),
      h(
        "div.checks.column",
        null,
        check(t("scaffold.nonRoot"), o.nonRoot, (on) => {
          o.nonRoot = on;
          changed();
        }),
        check(t("scaffold.health"), o.health, (on) => {
          o.health = on;
          changed();
        }),
        check(t("scaffold.composeToo"), o.compose, (on) => {
          o.compose = on;
          changed();
        }),
        check(t("scaffold.redis"), o.cache, (on) => {
          o.cache = on;
          changed();
        }),
      ),
      field(
        t("scaffold.database"),
        select(
          [
            ["", t("common.none")],
            ["postgres", "PostgreSQL"],
            ["mysql", "MySQL"],
          ],
          o.db,
          (v) => {
            o.db = /** @type {any} */ (v);
            changed();
          },
          t("scaffold.database"),
        ),
      ),
      field(
        t("scaffold.saveInto"),
        input({
          placeholder: "/Users/you/code/app",
          mono: true,
          label: t("scaffold.folder"),
          onInput: (v) => {
            folder = v;
          },
        }),
        t("scaffold.folderHint"),
      ),
    ),
    h("div.scaffold-preview", null, tabs, code),
  );
  const dialog = app.overlay.dialog({
    title: t("builds.writeDockerfile"),
    subtitle: t("scaffold.subtitle"),
    icon: "wand",
    wide: true,
    body,
    actions: [
      button({
        label: t("scaffold.tailor"),
        icon: "sparkle",
        kind: "desk-btn-quiet ai lead",
        onClick: () =>
          app.ai.tailorScaffold(o, current(), (/** @type {Array<[string, string]>} */ files) => {
            custom = files;
            draw();
          }),
      }),
      button({
        label: t("common.copy"),
        icon: "copy",
        kind: "desk-btn-quiet",
        onClick: () => void app.act.copy(current().find(([n]) => n === tab)?.[1] ?? "", tab),
      }),
      save,
    ],
  });
  changed();
}
