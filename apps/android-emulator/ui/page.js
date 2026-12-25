import { showError } from "@endue-ai/ui";
import { installAgentTools } from "./agent.js";
import { createAndroid } from "./android.js";
import { createConnection } from "./connection.js";
import { createDisplay } from "./display.js";
import { createProcesses } from "./process.js";
import { wireTools } from "./tools.js";
import { note, shown, t, useMessages } from "./words.js";

/** Several sentences as the lines of one paragraph. @param {string[]} words */
const lines = (words) => {
  const said = document.createDocumentFragment();
  for (const [i, line] of words.entries())
    said.append(...(i > 0 ? [document.createElement("br")] : []), line);
  return said;
};

/** The page, on `doc`, for the app `ctx`: every word comes from the catalogs and follows the desk's language. */
export async function mountPage(ctx, doc) {
  useMessages(ctx.messages);
  const el = (id) => doc.getElementById(id);
  const picker = el("device");
  const connect = el("connect");
  const sdkKey = "endue.android-emulator.sdk";
  let root = (await ctx.settings.get(sdkKey)) || "";
  const procs = createProcesses(ctx.bridge, () => root);
  const android = createAndroid(procs);
  let session = { phase: "idle" };
  let sessionId = null;
  let busy = false;
  let inventory = [];
  let tools, discovery;
  const targets = new Map();
  let said = "";
  let presented = { drawn: false, paused: false };
  const report = (text) => {
    said = text;
    el("feedback").textContent = shown(text);
  };
  const connecting = (next) => {
    el("connection").textContent = shown(next);
  };
  let connectionNote = note("status.hint", {}, "Refresh devices to find local emulators.");
  const display = createDisplay(
    el("display"),
    android,
    report,
    (next) => {
      presented = next;
      wording();
    },
    (message) => connection.disconnect(message),
    procs.withoutPrompt,
  );
  /** The words that depend on the state of the page: drawn again on a change of language. */
  function wording() {
    const { drawn, paused } = presented;
    el("display-message").hidden = drawn;
    el("display-message").textContent = t(
      session.phase === "connected"
        ? paused
          ? "display.paused"
          : "display.waiting"
        : "display.empty",
    );
    el("pause").textContent = t(paused ? "nav.resume" : "nav.pause");
  }
  function controls() {
    const idle = session.phase === "idle";
    const online = session.phase === "connected";
    const target = targets.get(picker.value);
    picker.disabled = !idle || !targets.size;
    connect.disabled = idle && !target;
    connect.textContent = t(
      online
        ? "connect.disconnect"
        : !idle
          ? "cancel"
          : target && !target.serial
            ? "connect.start"
            : "connect.connect",
    );
    el("refresh").disabled = !idle || Boolean(discovery);
    el("sdk").elements.root.disabled = !idle;
    el("sdk").querySelector("button").disabled = !idle;
    el("navigation").disabled = !online || busy;
    for (const b of doc.querySelectorAll("[data-online]")) b.disabled = !online || busy;
  }
  const connection = createConnection(android, (next) => {
    session = next;
    sessionId = next.phase === "connected" ? `${next.serial}/${crypto.randomUUID()}` : null;
    busy = false;
    connectionNote = next.note ?? next.message;
    connecting(connectionNote);
    tools?.reset();
    display.select(next.phase === "connected" ? next : undefined);
    controls();
    if (next.phase === "connected") tools?.opened(next);
  });
  async function operate(work, expected) {
    if (expected && (session.phase !== "connected" || sessionId !== expected))
      throw new Error("That emulator session changed.");
    if (busy && expected) throw new Error("The emulator is already taking another action.");
    if (session.phase !== "connected" || busy) return;
    const selected = session;
    const operationSignal = android.bindTransport(
      AbortSignal.any([selected.signal]),
      selected.transportId,
    );
    const signal = expected ? procs.withoutPrompt(operationSignal) : operationSignal;
    busy = true;
    controls();
    report(note("status.working", {}, "Working…"));
    display.wake();
    try {
      if (expected) await android.verifyTransport(selected.serial, signal);
      const message = await work({ ...selected, signal });
      if (expected && session !== selected) throw new Error("That emulator session changed.");
      if (session === selected) report(message ?? "");
      return message;
    } catch (error) {
      if (session === selected) report(error);
      if (expected) throw error;
    } finally {
      display.wake();
      if (session === selected) {
        busy = false;
        controls();
      }
    }
  }
  async function refresh() {
    discovery?.abort();
    const controller = new AbortController();
    discovery = controller;
    const previous = picker.value;
    targets.clear();
    controls();
    connectionNote = note("status.looking", {}, "Looking for local devices…");
    connecting(connectionNote);
    const { devices, avds, warnings } = await android.inventory(controller.signal);
    if (controller.signal.aborted) return;
    const running = document.createElement("optgroup");
    running.label = t("device.running");
    running.dataset.group = "device.running";
    const listed = [];
    for (const d of devices) {
      listed.push({ id: d.serial, ...d });
      const option = new Option(`${d.avd || d.serial} · ${d.avd ? d.serial : d.state}`, d.serial);
      option.disabled = d.state !== "device";
      running.append(option);
      if (!option.disabled) targets.set(d.serial, d);
    }
    const installed = document.createElement("optgroup");
    installed.label = t("device.available");
    installed.dataset.group = "device.available";
    for (const avd of avds.filter((a) => !devices.some((d) => d.avd === a))) {
      const id = `avd:${avd}`;
      listed.push({ id, avd });
      installed.append(new Option(avd, id));
      targets.set(id, { avd });
    }
    picker.replaceChildren();
    inventory = listed;
    if (running.children.length) picker.append(running);
    if (installed.children.length) picker.append(installed);
    if (targets.size) picker.value = targets.has(previous) ? previous : targets.keys().next().value;
    else if (!running.children.length) picker.add(new Option(t("device.none"), ""));
    // A program's own words go behind Details; the app's own say it all: one is the panel's text,
    // two are its lines.
    const words = warnings.filter((w) => w?.id).map(shown);
    const title = t("device.notListed");
    const said =
      words.length === 1
        ? { text: words[0] }
        : words.length > 1
          ? { title, cause: lines(words) }
          : { title, error: warnings[0] };
    showError(el("discovery-error"), warnings.length ? { ...said, tone: "warning" } : null);
    connectionNote = targets.size
      ? note("status.pick", {}, "Choose a running emulator or start a virtual device.")
      : note(
          "status.create",
          {},
          "Create an Android virtual device in Device Manager, then refresh.",
        );
    connecting(connectionNote);
    discovery = undefined;
    controls();
  }
  tools = await wireTools(doc, ctx.bridge, android, {
    operate,
    report,
    disconnect: connection.disconnect,
  });
  installAgentTools(ctx.commands, {
    state: () => ({
      phase: session.phase,
      discovering: Boolean(discovery),
      devices: inventory,
      picked: picker.value || null,
      session: sessionId ? { id: sessionId, serial: session.serial, label: session.label } : null,
      preview: display.state(),
      ...tools.state(),
    }),
    operate,
    android,
    display,
    tools,
    disconnect: connection.disconnect,
  });
  picker.addEventListener("change", controls);
  connect.addEventListener("click", () => {
    if (session.phase !== "idle") {
      connection.disconnect();
      controls();
    } else {
      const target = targets.get(picker.value);
      if (target) void connection.open(target);
    }
  });
  el("refresh").addEventListener("click", () => void refresh());
  for (const b of doc.querySelectorAll("[data-key]"))
    b.addEventListener(
      "click",
      () =>
        void operate(({ serial, signal }) =>
          android.key(serial, b.dataset.key, signal).then(() => ""),
        ),
    );
  el("rotate").addEventListener(
    "click",
    () => void operate(({ serial, signal }) => android.rotate(serial, signal)),
  );
  el("pause").addEventListener("click", display.toggle);
  const settings = el("sdk");
  settings.elements.root.value = root;
  settings.addEventListener("submit", async (event) => {
    event.preventDefault();
    const next = settings.elements.root.value.trim();
    if (next && !/^(?:\/|[A-Za-z]:[\\/])/.test(next))
      return report(note("error.sdkAbsolute", {}, "Enter an absolute Android SDK directory."));
    try {
      await ctx.settings.set(sdkKey, next);
      root = next;
      await refresh();
    } catch (error) {
      report(error);
    }
  });
  /** The page's own words: the static ones by their data attributes, the rest where they are drawn. */
  function label() {
    const each = (name, set) => {
      for (const node of doc.querySelectorAll(`[data-${name}]`)) set(node, t(node.dataset[name]));
    };
    each("t", (node, words) => {
      node.textContent = words;
    });
    each("label", (node, words) => node.setAttribute("aria-label", words));
    each("example", (node, words) => node.setAttribute("placeholder", words));
    doc.title = t("title");
    for (const group of picker.querySelectorAll("optgroup")) group.label = t(group.dataset.group);
    for (const option of picker.options) if (!option.value) option.textContent = t("device.none");
    connecting(connectionNote);
    report(said);
    wording();
    tools.redraw();
    controls();
  }
  label();
  const unfollow = ctx.messages.onChange(label);
  const leave = () => {
    unfollow();
    discovery?.abort();
    connection.disconnect();
    display.dispose();
    procs.dispose();
  };
  window.addEventListener("pagehide", leave, { once: true });
}
