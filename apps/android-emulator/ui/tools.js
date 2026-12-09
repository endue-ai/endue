import { builtins, environmentSteps, savedPresets } from "./environment.js";
import { Failure, note, t } from "./words.js";

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const png = () => [{ name: t("dialog.png"), extensions: ["png"] }];
const apk = () => [{ name: t("dialog.apk"), extensions: ["apk"] }];

export async function wireTools(doc, bridge, android, { operate, report, disconnect }) {
  const el = (id) => doc.getElementById(id);
  const click = (id, work) => el(id).addEventListener("click", () => void operate(work));
  const dialog = el("confirm");
  el("confirm-cancel").addEventListener("click", () => dialog.close("cancel"));
  el("confirm-action").addEventListener("click", () => dialog.close("accept"));
  async function confirm(title, message, action) {
    el("confirm-title").textContent = title;
    el("confirm-message").textContent = message;
    el("confirm-action").textContent = action;
    dialog.returnValue = "cancel";
    const closed = new Promise((resolve) =>
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "accept"), {
        once: true,
      }),
    );
    dialog.showModal();
    el("confirm-cancel").focus();
    return closed;
  }

  let log = "";
  const filterLogs = () => {
    const query = el("log-filter").value.toLowerCase();
    const lines = log
      .split(/\r?\n/)
      .filter((line) => line.length > 0 && line.toLowerCase().includes(query));
    el("log-output").textContent = lines.join("\n") || (log ? t("logs.none") : "");
  };
  el("log-filter").addEventListener("input", filterLogs);

  let snapshotNames = [];
  const snapshotList = (names = snapshotNames) => {
    snapshotNames = names;
    const select = el("snapshots");
    const selected = select.value;
    select.replaceChildren(
      ...(names.length
        ? names.map((n) => new Option(n, n))
        : [new Option(t("snapshots.none"), "")]),
    );
    if (names.includes(selected)) select.value = selected;
  };
  async function loadSnapshots({ serial, signal }) {
    const names = await android.snapshots(serial, signal);
    if (!signal.aborted) snapshotList(names);
    return names;
  }
  async function loadApps({ serial, signal }) {
    const packages = await android.packages(serial, signal);
    if (signal.aborted) return;
    const select = el("packages");
    const previous = select.value;
    select.replaceChildren(...packages.map((id) => new Option(id, id)));
    if (!packages.length) select.add(new Option(t("apps.none"), ""));
    if (packages.includes(previous)) select.value = previous;
    if (select.value !== previous) el("app-output").textContent = "";
    return packages;
  }
  const choices = (id) => [...el(id).options].map((option) => option.value).filter(Boolean);
  const inspect = async ({ serial, signal }, id, action) => {
    const text = await android.inspectApp(serial, id, action, signal);
    if (!signal.aborted) el("app-output").textContent = text;
    return text;
  };
  for (const button of doc.querySelectorAll("[data-inspect]")) {
    button.addEventListener(
      "click",
      () =>
        void operate(async (session) => {
          await inspect(session, el("packages").value, button.dataset.inspect);
        }),
    );
  }
  el("packages").addEventListener("change", () => {
    el("app-output").textContent = "";
  });
  click("list-apps", async (session) => {
    await loadApps(session);
  });
  for (const button of doc.querySelectorAll("[data-panel]")) {
    button.addEventListener("click", () => {
      for (const tab of doc.querySelectorAll("[data-panel]")) {
        const selected = tab === button;
        tab.setAttribute("aria-pressed", String(selected));
        el(tab.dataset.panel).hidden = !selected;
      }
      if (button.dataset.panel === "apps")
        void operate(async (session) => {
          await loadApps(session);
        });
      if (button.dataset.panel === "tools")
        void operate(async (session) => {
          await loadSnapshots(session);
        });
    });
  }
  click("list-snapshots", async (session) => {
    await loadSnapshots(session);
  });
  click("restore", async ({ serial, signal }) => {
    const tag = el("snapshots").value;
    if (!tag) throw new Failure("error.pickSnapshot", {}, "Choose a saved snapshot first.");
    if (
      !(await confirm(t("restore.title", { tag }), t("restore.message"), t("restore.action"))) ||
      signal.aborted
    )
      return;
    await android.snapshot(serial, "load", tag, signal);
    return note("status.restored", { tag }, `Restored ${tag}.`);
  });
  el("save-snapshot").addEventListener("submit", (event) => {
    event.preventDefault();
    const tag = el("save-snapshot").elements.name.value.trim();
    void operate(async (session) => {
      const names = await loadSnapshots(session);
      if (session.signal.aborted) return;
      if (
        names.includes(tag) &&
        !(await confirm(t("replace.title", { tag }), t("replace.message"), t("replace.action")))
      )
        return;
      await android.snapshot(session.serial, "save", tag, session.signal);
      await loadSnapshots(session);
      if (!session.signal.aborted) el("snapshots").value = tag;
      return note("status.saved", { tag }, `Saved ${tag}.`);
    });
  });
  click("install", async ({ serial, signal }) => {
    const file = await bridge.call("dialog.open", {
      kind: "files",
      title: t("install.title"),
      filters: apk(),
    });
    if (file.cancelled || signal.aborted) return;
    await android.install(serial, file.paths[0], signal);
    await loadApps({ serial, signal });
    return note("status.installed", {}, "Android installed the APK.");
  });
  click("screenshot", async ({ serial, signal }) => {
    const blob = await android.capture(serial, signal);
    if (signal.aborted) return;
    const file = await bridge.call("dialog.save", {
      title: t("screenshot.title"),
      suggestedName: `${serial}.png`,
      filters: png(),
    });
    if (file.cancelled || signal.aborted) return;
    const content = await asBase64(blob);
    if (signal.aborted) return;
    await bridge.call("fs.write", {
      path: file.path,
      encoding: "base64",
      content,
      scope: { permission: "fs:write", paths: [file.path] },
    });
    return note("status.screenshot", { path: file.path }, `Saved the screenshot to ${file.path}.`);
  });
  click("read-logs", async ({ serial, signal }) => {
    const text = await android.logs(serial, el("priority").value, signal);
    if (!signal.aborted) {
      log = text;
      filterLogs();
    }
    return note("status.logs", {}, "Logcat refreshed.");
  });
  click("power", async ({ serial, label, signal }) => {
    if (
      !(await confirm(t("power.title", { label }), t("power.message"), t("power.action"))) ||
      signal.aborted
    )
      return;
    await android.powerOff(serial, signal);
    if (!signal.aborted)
      disconnect(
        note(
          "status.shutDown",
          { label },
          `Shut down ${label}. Refresh the devices to start it again.`,
        ),
      );
  });

  const form = el("environment");
  const presets = el("preset");
  let saved = savedPresets(
    (await bridge.call("store.get", { key: "presets" }).catch(() => ({}))).value,
  );
  const all = () => [...builtins, ...saved];
  function drawPresets(selected = presets.value) {
    presets.replaceChildren(
      new Option(t("preset.custom"), ""),
      ...all().map((p) => new Option(p.id ? t(`preset.${p.id}`) : p.name, p.name)),
    );
    presets.value = selected;
  }
  drawPresets();
  presets.addEventListener("change", () => {
    const p = all().find((p) => p.name === presets.value);
    for (const field of form.querySelectorAll("[name]")) field.value = p?.values[field.name] ?? "";
    el("save-preset").elements.name.value = saved.includes(p) ? p.name : "";
  });
  form.addEventListener("input", (event) => {
    if (event.target !== presets) presets.value = "";
  });
  const values = () => Object.fromEntries(new FormData(form));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void operate(async ({ serial, signal }) => {
      const count = await android.apply(serial, values(), signal);
      return note("status.applied", { count }, `Applied ${count} device changes.`);
    });
  });
  el("save-preset").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    try {
      const name = form.elements.name.value.trim();
      const v = values();
      environmentSteps(v);
      if (!name || builtins.some((p) => p.name === name))
        throw new Failure("error.presetName", {}, "Choose a name for your own preset.");
      const next = [...saved.filter((p) => p.name !== name), { name, values: v }];
      if (next.length > 24)
        throw new Failure(
          "error.presetFull",
          {},
          "Choose an existing preset name to replace one of your 24 presets.",
        );
      await bridge.call("store.set", { key: "presets", value: next });
      saved = next;
      drawPresets(name);
      report(note("status.preset", { name }, `Saved preset ${name}.`));
    } catch (error) {
      report(error);
    } finally {
      button.disabled = false;
    }
  });
  return {
    state: () => ({
      apps: choices("packages"),
      snapshots: choices("snapshots"),
      presets: all().map(({ name, values }) => ({ name, values })),
      conditions: values(),
    }),
    inspect,
    loadApps,
    redraw() {
      drawPresets();
      snapshotList();
      for (const o of el("packages").options) if (!o.value) o.textContent = t("apps.none");
      filterLogs();
    },
    loadSnapshots,
    reset() {
      if (dialog.open) dialog.close("cancel");
      snapshotList([]);
      el("packages").replaceChildren();
      el("app-output").textContent = "";
      log = "";
      el("log-output").textContent = "";
      report("");
    },
    opened(session) {
      if (!el("apps").hidden)
        void operate(async (selected) => {
          await loadApps(selected);
        });
      if (!el("tools").hidden)
        void operate(async () => {
          await loadSnapshots(session);
        });
    },
  };
}
