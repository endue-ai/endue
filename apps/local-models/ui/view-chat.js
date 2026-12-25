// The chat section: the thread list, the conversation with its header (the model in use, the
// title), the composer under it. While an answer streams only its message redraws, and the view
// follows it down unless the person scrolled up to read.
import { fill, h, icon, iconButton, relabel, shortcut } from "./dom.js";
import { exportThread } from "./edit.js";
import { openMenu } from "./menu.js";
import { drawMessage, messageEl } from "./message.js";
import { t, weave } from "./say.js";
import { path } from "./threads.js";
import { composerView } from "./view-composer.js";
import { inspectorView } from "./view-inspector.js";
import { modelLabel } from "./view-picker.js";
import { threadsView } from "./view-threads.js";

/** @typedef {import("./app.js").App} App */

/** The cards of an empty chat: a catalog id for the title and one for the prompt each. */
const SUGGESTIONS = [
  { icon: "lightbulb", title: "suggest.explain.title", prompt: "suggest.explain.prompt" },
  { icon: "code", title: "suggest.code.title", prompt: "suggest.code.prompt" },
  { icon: "pen", title: "suggest.write.title", prompt: "suggest.write.prompt" },
  { icon: "book", title: "suggest.summarize.title", prompt: "suggest.summarize.prompt" },
];

/** The open chat's menu: rename, pin, export, remove. @param {App} app @param {MouseEvent} e */
function threadMenu(app, e) {
  const thread = app.S.get().thread;
  const saved = Boolean(thread && Object.keys(thread.nodes).length);
  if (!thread) return;
  openMenu(e, [
    {
      label: t("menu.rename"),
      icon: "edit",
      disabled: !saved,
      run: () => app.S.signal("rename", thread.id),
    },
    {
      label: thread.pinned ? t("menu.unpin") : t("menu.pin"),
      icon: "pin",
      disabled: !saved,
      run: () => void app.updateThread(thread.id, { pinned: !thread.pinned }),
    },
    { separator: true },
    {
      label: t("menu.exportMarkdown"),
      icon: "download",
      disabled: !saved,
      run: () => void exportThread(app, "md"),
    },
    {
      label: t("menu.exportJson"),
      icon: "code",
      disabled: !saved,
      run: () => void exportThread(app, "json"),
    },
    { separator: true },
    {
      label: t("menu.trash"),
      icon: "trash",
      danger: true,
      disabled: !saved,
      run: () => void app.deleteThread(thread.id),
    },
  ]);
}

/** @param {App} app */
export function chatView(app) {
  const { S } = app;
  const threads = threadsView(app);
  const conv = h("div.lm-conv");
  const scroller = h("div.lm-scroll", null, conv);
  const composer = composerView(app);
  const pickerButton = h("button.desk-btn.desk-btn-quiet.lm-model-pill", {
    type: "button",
    "aria-haspopup": "dialog",
    onClick: () => S.set({ picker: true }),
  });
  const title = h("div.lm-title");
  const sidebarButton = iconButton("panelLeft", "", () => {
    S.set({ sidebar: !S.get().sidebar });
    app.savePrefs();
  });
  const moreButton = iconButton("more", "", (e) => threadMenu(app, e), {
    class: "lm-head-more",
  });
  const settingsButton = iconButton(
    "sliders",
    "",
    () => {
      S.set({ inspector: !S.get().inspector });
      app.savePrefs();
    },
    { class: "lm-head-insp" },
  );
  const newButton = iconButton("newChat", "", () => app.newChat(), { class: "lm-head-new" });
  const header = h(
    "header.lm-head",
    null,
    sidebarButton,
    pickerButton,
    title,
    h("div.lm-head-spacer"),
    moreButton,
    settingsButton,
    newButton,
  );
  const jump = iconButton(
    "chevronDown",
    t("chat.toEnd"),
    () => {
      follow = true;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
    },
    { class: "lm-jump", hidden: true },
  );
  const main = h("main.lm-main", null, header, scroller, jump, composer.el);
  const inspector = inspectorView(app);
  const el = h("section.lm-chat", null, threads.el, main, inspector.el);

  let follow = true;
  scroller.addEventListener("scroll", () => {
    follow = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
    jump.hidden = follow;
  });
  const toBottom = () => {
    if (follow) scroller.scrollTop = scroller.scrollHeight;
  };

  function drawHeader() {
    relabel(sidebarButton, t("chat.toggleChats"));
    relabel(moreButton, t("chat.options"));
    relabel(settingsButton, t("chat.settings"));
    relabel(newButton, t("threads.newShort"));
    relabel(jump, t("chat.toEnd"));
    const { thread, selected, models, servers } = S.get();
    const key = thread?.model ?? selected;
    const model = models.find((m) => `${m.serverId}|${m.id}` === key);
    const server = servers.find((s) => key?.startsWith(`${s.id}|`));
    fill(
      pickerButton,
      h("span.lm-pill-dot", {
        dataset: { state: model ? (model.loaded ? "loaded" : "ready") : "none" },
      }),
      h(
        "span.lm-pill-name",
        null,
        model ? model.name : key ? modelLabel(key) : t("chat.chooseModel"),
      ),
      model?.quant || model?.params
        ? h(
            "span.lm-pill-meta",
            null,
            [model.name.includes(model.params ?? "\u0000") ? "" : model.params, model.quant]
              .filter(Boolean)
              .join(" · "),
          )
        : null,
      server && !model ? h("span.lm-pill-meta", null, t("chat.notFound")) : null,
      icon("chevronDown", "lm-caret", 14),
    );
    pickerButton.title = shortcut(
      model
        ? t("chat.modelOn", { id: model.id, server: server?.label ?? "?" })
        : t("chat.chooseModelHint"),
    );
    fill(title, thread && Object.keys(thread.nodes).length ? thread.title : "");
    el.dataset.sidebar = S.get().sidebar ? "1" : "0";
    el.dataset.inspector = S.get().inspector ? "1" : "0";
    header
      .querySelector(".lm-head-insp")
      ?.setAttribute("aria-pressed", S.get().inspector ? "true" : "false");
  }

  function emptyState() {
    const { models, servers, scanning, ready } = S.get();
    const online = servers.filter((s) => s.status === "online");
    const chatModels = models.filter((m) => !m.caps.includes("embedding"));
    if (ready && !online.length && !scanning)
      return h(
        "div.lm-empty",
        null,
        h("div.lm-empty-mark", null, icon("server", "", 20)),
        h("h1.lm-empty-title", null, t("chat.noServer.title")),
        h("p.lm-empty-text", null, t("chat.noServer.text")),
        h(
          "div.lm-empty-actions",
          null,
          h(
            "button.desk-btn.desk-btn-primary",
            { type: "button", onClick: () => void app.scan() },
            icon("refresh"),
            t("action.lookAgain"),
          ),
          h(
            "button.desk-btn",
            { type: "button", onClick: () => S.set({ view: "models" }) },
            icon("server"),
            t("chat.addServer"),
          ),
        ),
      );
    const key = S.get().thread?.model ?? S.get().selected;
    const model = models.find((m) => `${m.serverId}|${m.id}` === key);
    const server = servers.find((s) => key?.startsWith(`${s.id}|`));
    return h(
      "div.lm-empty",
      null,
      h("div.lm-empty-mark", null, icon("sparkle", "", 20)),
      h("h1.lm-empty-title", null, t("chat.empty.title")),
      h(
        "p.lm-empty-text",
        null,
        model
          ? weave(
              "chat.empty.on",
              { server: server?.label ?? t("chat.localServer") },
              { model: h("strong", null, model.name) },
            )
          : chatModels.length
            ? t("chat.empty.choose")
            : scanning
              ? t("shell.scanning")
              : t("chat.empty.noModels"),
      ),
      h(
        "div.lm-suggest",
        null,
        SUGGESTIONS.map((s) =>
          h(
            "button.desk-btn.lm-suggest-card",
            {
              type: "button",
              disabled: !model,
              onClick: () => void app.send(t(s.prompt)),
            },
            icon(/** @type {any} */ (s.icon)),
            h("span.lm-suggest-title", null, t(s.title)),
            h("span.lm-suggest-text", null, t(s.prompt)),
          ),
        ),
      ),
    );
  }

  /** @type {Map<string, HTMLElement>} */
  let shown = new Map();

  function drawConversation() {
    const { thread, generating } = S.get();
    const nodes = thread ? path(thread).filter((n) => n.role !== "tool") : [];
    if (!thread || !nodes.length) {
      shown = new Map();
      fill(conv, emptyState());
      conv.dataset.empty = "1";
      return;
    }
    conv.dataset.empty = "";
    /** @type {Map<string, HTMLElement>} */
    const next = new Map();
    const els = nodes.map((node) => {
      const live = generating?.nodeId === node.id;
      const old = shown.get(node.id);
      if (old) {
        drawMessage(app, thread, node, old, { live });
        next.set(node.id, old);
        return old;
      }
      const made = messageEl(app, thread, node, { live });
      next.set(node.id, made);
      return made;
    });
    shown = next;
    conv.replaceChildren(...els);
    requestAnimationFrame(toBottom);
  }

  S.onSignal(
    "stream",
    (/** @type {{ node: import("./threads.js").Node, speed?: number }} */ { node, speed }) => {
      const thread = S.get().thread;
      const el2 = shown.get(node.id);
      // A frame that comes after the answer ended would draw it as still writing.
      if (!thread || !el2 || S.get().generating?.nodeId !== node.id) return;
      drawMessage(app, thread, node, el2, { live: true, speed });
      toBottom();
    },
  );

  S.on(["thread", "selected", "models", "servers", "sidebar", "inspector"], drawHeader);
  S.on(["thread", "generating", "models", "servers", "scanning", "ready"], (_s, changed) => {
    if (changed.has("thread")) follow = true;
    drawConversation();
  });
  drawHeader();
  drawConversation();

  el.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "l") {
      e.preventDefault();
      S.set({ picker: true });
    } else if (mod && e.key.toLowerCase() === "n" && !e.shiftKey) {
      e.preventDefault();
      app.newChat();
      composer.focus();
    } else if (mod && e.key.toLowerCase() === "b") {
      e.preventDefault();
      S.set({ sidebar: !S.get().sidebar });
      app.savePrefs();
    } else if (mod && e.key === ".") {
      e.preventDefault();
      S.set({ inspector: !S.get().inspector });
      app.savePrefs();
    } else if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      threads.focusSearch();
    }
  });
  return { el, focus: () => composer.focus() };
}
