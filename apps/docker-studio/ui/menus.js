// The menus of rows and stacks: what can be done to the containers chosen (one or many), and to a
// Compose stack. Items that do not apply to the state are left out rather than greyed.

import { portUrl, problemOf } from "./model.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").App} App
 * @typedef {import("./parse.js").Container} Container
 * @typedef {import("./overlay.js").Overlay} Overlay
 * @typedef {Parameters<Overlay["menu"]>[0]} Items
 */

/** @param {App} app @param {Container[]} rows @param {{ x: number, y: number } | HTMLElement} at */
export function containerMenu(app, rows, at) {
  const targets = rows.map((c) => ({ id: c.id, name: c.name, state: c.state }));
  const one = rows.length === 1 ? rows[0] : undefined;
  const any = (/** @type {(c: Container) => boolean} */ test) => rows.some(test);
  const go = (/** @type {import("./actions.js").ContainerOp} */ op) => () =>
    void app.act.container(op, targets);
  /** @type {Items} */
  const items = [];
  if (one) {
    items.push(
      {
        label: t("common.open"),
        icon: "container",
        run: () => app.open({ kind: "container", id: one.id }),
      },
      {
        label: t("common.logs"),
        icon: "logs",
        run: () => app.open({ kind: "container", id: one.id, tab: "logs" }),
      },
    );
    if (one.state === "running") {
      items.push({
        label: t("menu.terminal"),
        icon: "terminal",
        run: () => void app.act.shell(one),
      });
      items.push({
        label: t("common.files"),
        icon: "folder",
        run: () => app.open({ kind: "container", id: one.id, tab: "files" }),
      });
      const port = one.ports[0];
      if (port)
        items.push({
          label: t("menu.openUrl", { url: portUrl(port) }),
          icon: "external",
          run: () => void app.act.browse(portUrl(port)),
        });
    }
    if (problemOf(one))
      items.push({
        label: t("menu.diagnose"),
        icon: "sparkle",
        run: () => app.ai.diagnose(one.id),
      });
    items.push("-");
  }
  if (any((c) => c.state !== "running" && c.state !== "paused"))
    items.push({ label: t("common.start"), icon: "play", run: go("start") });
  if (any((c) => c.state === "running"))
    items.push({ label: t("common.stop"), icon: "stop", run: go("stop") });
  items.push({ label: t("common.restart"), icon: "restart", run: go("restart") });
  if (any((c) => c.state === "running"))
    items.push({ label: t("common.pause"), icon: "pause", run: go("pause") });
  if (any((c) => c.state === "paused"))
    items.push({ label: t("menu.resume"), icon: "play", run: go("unpause") });
  if (any((c) => c.state === "running"))
    items.push({ label: t("common.kill"), icon: "x", run: go("kill") });
  if (one) {
    items.push(
      "-",
      {
        label: t("menu.copyId"),
        icon: "copy",
        run: () => void app.act.copy(one.id, t("act.theId")),
      },
      {
        label: t("menu.copyName"),
        icon: "copy",
        run: () => void app.act.copy(one.name, t("act.theName")),
      },
      {
        label: t("menu.openImage"),
        icon: "image",
        run: () => app.open({ kind: "image", id: one.imageId }),
      },
    );
  }
  items.push("-", {
    label:
      rows.length > 1 ? t("menu.removeContainers", { count: rows.length }) : t("common.remove"),
    icon: "trash",
    danger: true,
    run: go("remove"),
  });
  app.overlay.menu(items, at);
}

/**
 * @param {App} app
 * @param {{ name: string, files: string[], dir: string, containers: Container[] }} s
 * @param {{ x: number, y: number } | HTMLElement} at
 */
export function stackMenu(app, s, at) {
  const up = s.containers.some((c) => c.state === "running");
  const compose = (/** @type {Parameters<App["act"]["compose"]>[0]} */ op) => () =>
    void app.act.compose(op, s.name);
  /** @type {Items} */
  const items = [
    {
      label: t("menu.openStack"),
      icon: "stack",
      run: () => app.open({ kind: "project", id: s.name }),
    },
    {
      label: t("menu.stackLogs"),
      icon: "logs",
      run: () => app.open({ kind: "project", id: s.name, tab: "logs" }),
    },
    "-",
    {
      label: t("menu.up"),
      icon: "play",
      run: compose("up"),
      disabled: s.files.length === 0,
    },
    up
      ? { label: t("common.stop"), icon: "stop", run: compose("stop") }
      : { label: t("common.start"), icon: "play", run: compose("start") },
    { label: t("common.restart"), icon: "restart", run: compose("restart") },
    {
      label: t("menu.pullImages"),
      icon: "download",
      run: compose("pull"),
      disabled: s.files.length === 0,
    },
  ];
  const file = s.files[0];
  if (file)
    items.push("-", {
      label: t("menu.openCompose"),
      icon: "file",
      run: () =>
        void app.ctx.commands
          .run("desk.files.open", { path: file })
          .catch(() => app.toast(t("act.cannotOpen", { path: file }), "danger")),
    });
  items.push("-", {
    label: t("menu.down"),
    icon: "trash",
    danger: true,
    run: compose("down"),
  });
  app.overlay.menu(items, at);
}

/** @param {App} app @param {import("./parse.js").Image[]} rows @param {{ x: number, y: number } | HTMLElement} at */
export function imageMenu(app, rows, at) {
  const one = rows.length === 1 ? rows[0] : undefined;
  /** @type {Items} */
  const items = [];
  if (one) {
    const ref = one.refs[0] ?? one.id;
    items.push(
      { label: t("menu.runImage"), icon: "play", run: () => app.dialogs.run(ref) },
      {
        label: t("common.open"),
        icon: "image",
        run: () => app.open({ kind: "image", id: one.id }),
      },
      {
        label: t("menu.layers"),
        icon: "layers",
        run: () => app.open({ kind: "image", id: one.id, tab: "layers" }),
      },
      "-",
    );
    if (one.refs[0])
      items.push({
        label: t("menu.pullAgain"),
        icon: "download",
        run: () => app.dialogs.pullRef(one.refs[0] ?? ""),
      });
    items.push(
      { label: t("menu.tagPush"), icon: "tag", run: () => app.dialogs.tag(one) },
      {
        label: t("menu.smaller"),
        icon: "sparkle",
        run: () => app.open({ kind: "image", id: one.id, tab: "layers" }),
      },
      "-",
      {
        label: t("menu.copyName"),
        icon: "copy",
        run: () => void app.act.copy(ref, t("act.theName")),
      },
      {
        label: t("menu.copyId"),
        icon: "copy",
        run: () => void app.act.copy(one.id, t("act.theId")),
      },
      "-",
    );
  }
  items.push({
    label: rows.length > 1 ? t("menu.removeImages", { count: rows.length }) : t("common.remove"),
    icon: "trash",
    danger: true,
    run: () => void app.act.removeImages(rows),
  });
  app.overlay.menu(items, at);
}
