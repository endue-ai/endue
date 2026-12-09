// Run a container: the image (a local one, or any reference, pulled on the way), a name, ports,
// volumes, variables, restart policy, network and command, with the image's own exposed ports and
// variables offered, and the docker run line it makes shown as it is typed, to copy.

import { button, h, icon } from "./dom.js";
import { errorText } from "./errors.js";
import { check, field, input, rows, select } from "./form.js";
import { formFor, runArgs, shellLine } from "./images.js";
import { imageName } from "./model.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app @param {string} [ref] */
export function openRunDialog(app, ref = "") {
  const images = app.store.state.images.filter((i) => !i.dangling);
  const find = (/** @type {string} */ r) =>
    app.store.state.images.find(
      (i) => i.refs.includes(r) || i.refs.includes(`${r}:latest`) || i.id === r,
    );
  const first = find(ref);
  const form = formFor(first?.refs[0] ?? ref, first?.exposed ?? []);
  const line = h("code.cmd-line");
  const problem = h("p.form-error", { role: "alert" });
  const runBtn = button({
    label: t("common.run"),
    icon: "play",
    kind: "desk-btn-primary",
    onClick: () => void go(),
  });

  const changed = () => {
    try {
      const args = runArgs(form);
      line.textContent = shellLine(args);
      problem.textContent = "";
      runBtn.disabled = !form.image.trim();
    } catch (error) {
      problem.textContent = errorText(error);
      runBtn.disabled = true;
    }
  };

  const listId = "ds-image-list";
  const imageField = input({
    value: form.image,
    placeholder: t("run.imagePlaceholder"),
    mono: true,
    list: listId,
    label: t("common.image"),
    onInput: (v) => {
      form.image = v;
      const known = find(v);
      hint.textContent = known
        ? t("run.hereRuns", { image: imageName(known) })
        : v.trim()
          ? t("run.pullsFirst")
          : "";
      changed();
    },
  });
  const hint = h(
    "small.field-hint",
    null,
    first ? t("run.hereRuns", { image: imageName(first) }) : "",
  );
  const datalist = h(
    "datalist",
    { id: listId },
    images.flatMap((i) => i.refs.map((r) => h("option", { value: r }))),
  );

  const portRows = rows({
    title: t("common.ports"),
    items: form.ports,
    make: () => ({ host: "", container: "", proto: "tcp" }),
    add: t("run.addPort"),
    empty: t("run.noPort"),
    changed,
    row: (p, ch) => [
      input({
        value: p.host,
        placeholder: t("run.hostPort"),
        mono: true,
        label: t("run.portHere"),
        onInput: (v) => {
          p.host = v;
          ch();
        },
      }),
      h("span.rows-arrow", null, icon("chevronRight", 14)),
      input({
        value: p.container,
        placeholder: t("run.containerPort"),
        mono: true,
        label: t("run.portInside"),
        onInput: (v) => {
          p.container = v;
          ch();
        },
      }),
      select(
        [
          ["tcp", "TCP"],
          ["udp", "UDP"],
        ],
        p.proto,
        (v) => {
          p.proto = v;
          ch();
        },
        t("run.protocol"),
      ),
    ],
  });
  const volumeRows = rows({
    title: t("common.volumes"),
    items: form.volumes,
    make: () => ({ source: "", target: "", readOnly: false }),
    add: t("run.addMount"),
    empty: t("run.noMount"),
    changed,
    row: (v, ch) => [
      input({
        value: v.source,
        placeholder: t("run.sourcePlaceholder"),
        mono: true,
        label: t("run.source"),
        list: "ds-volume-list",
        onInput: (x) => {
          v.source = x;
          ch();
        },
      }),
      h("span.rows-arrow", null, icon("chevronRight", 14)),
      input({
        value: v.target,
        placeholder: "/path/in/container",
        mono: true,
        label: t("run.target"),
        onInput: (x) => {
          v.target = x;
          ch();
        },
      }),
      check(t("run.readOnly"), v.readOnly, (on) => {
        v.readOnly = on;
        ch();
      }),
    ],
  });
  const volumes = h(
    "datalist",
    { id: "ds-volume-list" },
    app.store.state.volumes.map((v) => h("option", { value: v.name })),
  );
  const envRows = rows({
    title: t("run.env"),
    items: form.env,
    make: () => ({ key: "", value: "" }),
    add: t("run.addVariable"),
    changed,
    row: (e, ch) => [
      input({
        value: e.key,
        placeholder: "NAME",
        mono: true,
        label: t("common.name"),
        onInput: (v) => {
          e.key = v;
          ch();
        },
      }),
      h("span.rows-arrow", null, "="),
      input({
        value: e.value,
        placeholder: t("build.argValuePlaceholder"),
        mono: true,
        label: t("build.value"),
        onInput: (v) => {
          e.value = v;
          ch();
        },
      }),
    ],
  });
  const networks = app.store.state.networks.filter((n) => n.name !== "none");
  const body = h(
    "div.run-form",
    null,
    h(
      "div.form-grid",
      null,
      h(
        "label.field.span2",
        null,
        h("span.field-label", null, t("common.image")),
        imageField,
        hint,
        datalist,
      ),
      field(
        t("common.name"),
        input({
          placeholder: t("run.namePlaceholder"),
          label: t("common.name"),
          onInput: (v) => {
            form.name = v;
            changed();
          },
        }),
      ),
      field(
        t("common.restart"),
        select(
          [
            ["no", t("run.never")],
            ["unless-stopped", t("run.unlessStopped")],
            ["always", t("run.always")],
            ["on-failure", t("run.onFailure")],
          ],
          form.restart,
          (v) => {
            form.restart = v;
            changed();
          },
          t("run.restartPolicy"),
        ),
      ),
      field(
        t("run.network"),
        select(
          [
            ["", t("run.defaultNetwork")],
            ...networks.map((n) => /** @type {[string, string]} */ ([n.name, n.name])),
          ],
          "",
          (v) => {
            form.network = v;
            changed();
          },
          t("run.network"),
        ),
      ),
      field(
        t("common.command"),
        input({
          placeholder: t("run.commandPlaceholder"),
          mono: true,
          label: t("common.command"),
          onInput: (v) => {
            form.command = v;
            changed();
          },
        }),
      ),
    ),
    portRows,
    volumeRows,
    volumes,
    envRows,
    h(
      "div.checks",
      null,
      check(t("run.autoRemove"), false, (on) => {
        form.remove = on;
        changed();
      }),
      check(t("run.interactive"), false, (on) => {
        form.interactive = on;
        changed();
      }),
    ),
    h(
      "div.cmd-preview",
      null,
      h("span.field-label", null, t("build.commandLine")),
      h(
        "div.cmd-box",
        null,
        line,
        button({
          label: t("run.copyCommand"),
          icon: "copy",
          hideLabel: true,
          onClick: () => void app.act.copy(line.textContent ?? "", t("run.theCommand")),
        }),
      ),
    ),
    problem,
  );
  const dialog = app.overlay.dialog({
    title: t("run.title"),
    subtitle: t("run.subtitle"),
    icon: "play",
    wide: true,
    body,
    actions: [
      button({ label: t("common.cancel"), kind: "desk-btn-quiet", onClick: () => dialog.close() }),
      runBtn,
    ],
  });
  const go = async () => {
    runBtn.disabled = true;
    runBtn.replaceChildren(h("span.spinner"), ` ${t("run.starting")}`);
    const ok = await app.images.run(runArgs(form), form.name || form.image);
    if (ok) dialog.close();
    else {
      runBtn.disabled = false;
      runBtn.replaceChildren(icon("play"), h("span.label", null, t("common.run")));
    }
  };
  changed();
  if (!first) imageField.focus();
}
