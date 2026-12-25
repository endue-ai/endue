// The assistant: a panel at the right that every AI action answers in, one entry per question,
// and where the person asks their own about this engine (with suggestions for what is on screen).
// Each entry shows what was asked, then the answer as a card, or why there is none.

import { errorPanel } from "@endue-ai/ui";
import { createAsker } from "./ai-ask.js";
import { answerCard, diagnosisCard, filesCard, fixesCard, logsCard } from "./ai-cards.js";
import * as P from "./ai-prompts.js";
import { button, h, icon } from "./dom.js";
import { failed } from "./errors.js";
import { historyArgs, parseHistory } from "./images.js";
import { imageName, problemOf } from "./model.js";
import { objectRef } from "./refs.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function createAssistant(app) {
  const asker = createAsker(app.ctx.bridge);
  const thread = h("div.ai-thread", { role: "log" });
  const chips = h("div.ai-chips");
  const box = /** @type {HTMLTextAreaElement} */ (h("textarea.desk-field.ai-input", { rows: "2" }));
  const head = h("header.ai-head");
  const row = h("div.ai-input-row");
  const panel = h(
    "aside.ai-panel",
    { hidden: true },
    head,
    thread,
    h(
      "form.ai-compose",
      {
        onSubmit: (/** @type {Event} */ e) => {
          e.preventDefault();
          send();
        },
      },
      chips,
      row,
    ),
  );
  document.body.append(panel);

  const empty = () =>
    h(
      "div.ai-empty",
      null,
      h("span.ai-mark.big", null, icon("sparkle", 22)),
      h("b", null, t("ai.emptyTitle")),
      h("p", null, t("ai.emptyText")),
    );

  /** The panel's own words, in the language now: drawn at the start and again at a change. */
  const label = () => {
    panel.setAttribute("aria-label", t("ai.title"));
    thread.setAttribute("aria-label", t("ai.answers"));
    box.placeholder = t("ai.placeholder");
    box.setAttribute("aria-label", t("ai.question"));
    head.replaceChildren(
      h("span.ai-mark", null, icon("sparkle", 16)),
      h("div", null, h("b", null, t("ai.title")), h("small", null, t("ai.subtitle"))),
      h("span.grow"),
      button({
        label: t("ai.clear"),
        icon: "trash",
        hideLabel: true,
        onClick: () => thread.replaceChildren(empty()),
      }),
      button({ label: t("common.close"), icon: "x", hideLabel: true, onClick: () => close() }),
    );
    row.replaceChildren(
      box,
      button({
        label: t("ai.send"),
        icon: "send",
        hideLabel: true,
        kind: "desk-btn-primary",
        attrs: { type: "submit" },
      }),
    );
    if (thread.querySelector(".ai-empty")) thread.replaceChildren(empty());
    if (!panel.hidden) drawChips();
  };
  label();
  thread.append(empty());
  app.ctx.messages?.onChange?.(label);

  const close = () => {
    panel.hidden = true;
    document.body.classList.remove("ai-open");
  };
  /** Show the panel; with a question, ask it at once. */
  const open = (question = "") => {
    panel.hidden = false;
    document.body.classList.add("ai-open");
    drawChips();
    box.focus();
    if (question) {
      box.value = question;
      send();
    }
  };
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === "Escape") close();
  });

  /** What the page on screen is about, for the question and the suggestions. */
  const focus = () => {
    const d = app.store.state.detail;
    if (!d) return "";
    if (d.kind === "container") {
      const c = app.store.state.containers.find((x) => x.id === d.id);
      return c ? P.containerFacts(c) : "";
    }
    return `${d.kind} ${d.id}`;
  };

  const drawChips = () => {
    const troubled = app.store.state.containers.find((c) => problemOf(c));
    const ideas = [
      troubled ? t("ai.whyFailed", { name: troubled.name }) : t("ai.anyUnhealthy"),
      t("ai.mostMemory"),
      t("ai.freeDisk"),
      t("ai.whichPorts"),
    ];
    chips.replaceChildren(
      ...ideas.map((q) =>
        h(
          "button.desk-btn.desk-btn-quiet.chip",
          {
            type: "button",
            onClick: () => {
              box.value = q;
              send();
            },
          },
          q,
        ),
      ),
    );
  };

  /**
   * One entry: what was asked, then the answer drawn by `draw`, or why there is none.
   * @param {string} title @param {string} asked @param {() => Promise<any>} job @param {(a: any) => HTMLElement} draw
   */
  const entry = async (title, asked, job, draw) => {
    open();
    thread.querySelector(".ai-empty")?.remove();
    const body = h(
      "div.ai-body",
      null,
      h("div.ai-thinking", null, h("span.spinner"), t("ai.thinking")),
    );
    const el = h(
      "article.ai-entry",
      null,
      h("div.ai-asked", null, h("small", null, title), asked ? h("p", null, asked) : null),
      body,
    );
    thread.append(el);
    el.scrollIntoView({ block: "end" });
    try {
      const answer = await job();
      body.replaceChildren(answer ? draw(answer) : h("p.muted", null, t("ai.wordsOnly")));
    } catch (error) {
      body.replaceChildren(errorPanel(document, failed(error)));
    }
    el.scrollIntoView({ block: "nearest" });
  };

  const send = () => {
    const q = box.value.trim();
    if (!q) return;
    box.value = "";
    void entry(
      t("ai.youAsked"),
      q,
      () => asker.ask(P.answerPrompt(q, app.store.state, focus()), P.TOOLS.answer),
      (a) => answerCard(app, a),
    );
  };

  return {
    open,
    close,
    toggle: () => (panel.hidden ? open() : close()),
    /** Why a container is in trouble, from its state and its last lines. @param {string} id */
    diagnose(id) {
      const c = app.store.state.containers.find((x) => x.id === id || x.name === id);
      if (!c) return;
      void entry(
        t("ai.diagnosis", { name: c.name }),
        problemOf(c)?.text ?? "",
        async () => {
          const { stdout, stderr } = await app.docker(
            ["logs", "--tail", "150", "--timestamps", "--", objectRef(c.id)],
            { timeoutMs: 20_000 },
          );
          const lines = `${stdout}\n${stderr}`.split("\n").filter(Boolean).sort();
          return asker.ask(P.diagnosePrompt(c, lines), P.TOOLS.diagnose);
        },
        (a) => diagnosisCard(app, a),
      );
    },
    /** @param {string} name @param {Array<{ text: string, source?: string }>} lines */
    explainLogs(name, lines) {
      const text = lines.map((l) => `${l.source ? `${l.source} | ` : ""}${l.text}`);
      void entry(
        t("ai.logsOf", { name }),
        t("ai.explainLines", { count: text.length }),
        () => asker.ask(P.logsPrompt(name, text), P.TOOLS.logs),
        (a) => logsCard(app, a),
      );
    },
    /** @param {import("./parse.js").Image} image @param {import("./images.js").Layer[]} layers */
    optimizeImage(image, layers) {
      void entry(
        t("ai.imageOf", { name: imageName(image) }),
        t("ai.smaller"),
        async () => {
          const list = layers.length
            ? layers
            : parseHistory((await app.docker(historyArgs(image.refs[0] ?? image.id))).stdout);
          return asker.ask(P.optimizePrompt(image, list), P.TOOLS.optimize);
        },
        (a) => fixesCard(app, a),
      );
    },
    /** @param {any} record @param {any} model */
    explainBuild(record, model) {
      void entry(
        t("ai.buildOf", { tag: record.tag }),
        t("ai.whyBuildFailed"),
        () => asker.ask(P.buildPrompt(record, model?.steps ?? record.steps), P.TOOLS.build),
        (a) => fixesCard(app, a),
      );
    },
    /** Tailor the writer's files to the project as the person describes it. @param {any} _o @param {Array<[string, string]>} files @param {(files: Array<[string, string]>) => void} use */
    tailorScaffold(_o, files, use) {
      open();
      thread.querySelector(".ai-empty")?.remove();
      const about = /** @type {HTMLTextAreaElement} */ (
        h("textarea.desk-field.ai-input", {
          rows: "3",
          placeholder: t("ai.projectPlaceholder"),
          "aria-label": t("ai.project"),
        })
      );
      const form = h(
        "article.ai-entry",
        null,
        h(
          "div.ai-asked",
          null,
          h("small", null, t("ai.tailorTitle")),
          h("p", null, t("ai.tailorAsk")),
        ),
        about,
        button({
          label: t("ai.tailor"),
          icon: "sparkle",
          kind: "desk-btn-primary",
          onClick: () => {
            const d = about.value.trim();
            if (!d) return;
            form.remove();
            void entry(
              t("ai.tailorTitle"),
              d,
              () => asker.ask(P.tailorPrompt(d, files), P.TOOLS.tailor),
              (a) => filesCard(app, a, use),
            );
          },
        }),
      );
      thread.append(form);
      about.focus();
    },
  };
}
