// Run a container: the image (a local one, or any reference, pulled on the way), a name, ports,
// volumes, variables, restart policy, network and command, with the image's own exposed ports and
// variables offered, and the docker run line it makes shown as it is typed, to copy.

import { commandBox, copyCommand } from "./command.js";
import { button, h, icon } from "./dom.js";
import { errorText } from "./errors.js";
import { check, field, input, offers, rows, select } from "./form.js";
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
  const line = h("code");
  const problem = h("p.desk-field-error", { role: "alert" });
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

  const imageField = input({
    value: form.image,
    placeholder: t("run.imagePlaceholder"),
    mono: true,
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
    "small.desk-hint",
    null,
    first ? t("run.hereRuns", { image: imageName(first) }) : "",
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
      offers(
        input({
          value: v.source,
          placeholder: t("run.sourcePlaceholder"),
          mono: true,
          label: t("run.source"),
          onInput: (x) => {
            v.source = x;
            ch();
          },
        }),
        app.store.state.volumes.map((volume) => volume.name),
      ),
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
    "div.desk-form.run-form",
    null,
    h(
      "div.desk-form-row.form-grid",
      null,
      h(
        "label.desk-form-field.span2",
        null,
        h("span", null, t("common.image")),
        offers(
          imageField,
          images.flatMap((i) => i.refs),
        ),
        hint,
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
    commandBox(t("build.commandLine"), line, copyCommand(app, line)),
    problem,
  );
  const dialog = app.overlay.dialog({
    title: t("run.title"),
    subtitle: t("run.subtitle"),
    wide: true,
    body,
    actions: [button({ label: t("common.cancel"), onClick: () => dialog.close() }), runBtn],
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
