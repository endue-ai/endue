// Where the person writes: a field that grows with the text, Enter to send and Shift+Enter for a
// new line, and one button that sends or, while an answer streams, stops it.
import { compact, contextUse } from "./context.js";
import { fill, h, icon } from "./dom.js";
import { editLastQuestion } from "./message.js";
import { number, t } from "./say.js";
import { attachView } from "./view-attach.js";

/** @typedef {import("./app.js").App} App */

/** What the meter says when it is held: exactly or about, with or without the limit, nearly full. */
const METER = {
  exact: {
    plain: "composer.meter.exact.plain",
    limit: "composer.meter.exact.limit",
    full: "composer.meter.exact.full",
  },
  about: {
    plain: "composer.meter.about.plain",
    limit: "composer.meter.about.limit",
    full: "composer.meter.about.full",
  },
};

/** @param {App} app */
export function composerView(app) {
  const { S } = app;
  const field = /** @type {HTMLTextAreaElement} */ (
    h("textarea.desk-field.lm-input", {
      rows: 1,
    })
  );
  const send = h("button.desk-btn.desk-btn-primary.lm-send", { type: "button" });
  const hint = h("div.lm-composer-hint");
  const ring = h("span.lm-ctx-ring");
  const meterText = h("span.lm-ctx-text");
  const meter = h("div.lm-ctx", { role: "meter" }, ring, meterText);
  const tools = h("div.lm-composer-tools");
  const box = h("div.lm-composer");
  const attach = attachView(app, { field, box, onChange: () => drawButton() });
  tools.append(attach.button);
  box.append(
    attach.tray,
    field,
    h("div.lm-composer-bar", null, tools, h("div.lm-composer-spacer"), hint, meter, send),
  );
  const footnote = h("div.lm-footnote");
  const el = h("div.lm-composer-wrap", null, box, footnote);
  const words = () => {
    field.placeholder = t("composer.placeholder");
    field.setAttribute("aria-label", t("composer.label"));
    meter.setAttribute("aria-label", t("composer.contextUsed"));
    footnote.textContent = t("composer.footnote");
  };

  const grow = () => {
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 280)}px`;
  };

  function submit() {
    if (S.get().generating) {
      app.stop();
      return;
    }
    const text = field.value;
    if (!text.trim() && !attach.count) return;
    field.value = "";
    grow();
    void app.send(text, attach.take());
  }

  field.addEventListener("input", () => {
    grow();
    drawButton();
    drawMeter();
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "ArrowUp" && !field.value && editLastQuestion(app)) {
      e.preventDefault();
    } else if (e.key === "Escape" && S.get().generating) {
      e.preventDefault();
      app.stop();
    }
  });
  send.addEventListener("click", submit);
  box.addEventListener("click", (e) => {
    if (e.target === box) field.focus();
  });

  function drawMeter() {
    const { used, limit, exact } = contextUse(S.get(), field.value);
    const share = limit ? Math.min(1, used / limit) : 0;
    meter.hidden = !used && !limit;
    meter.dataset.level = share > 0.9 ? "full" : share > 0.7 ? "high" : "";
    ring.style.setProperty("--lm-share", `${Math.round(share * 100)}%`);
    fill(
      meterText,
      limit
        ? `${compact(used)} / ${compact(limit)}`
        : t("composer.tokens", { used: compact(used) }),
    );
    const how = share > 0.9 ? "full" : limit ? "limit" : "plain";
    meter.title = t(METER[exact ? "exact" : "about"][how], {
      used: number(used),
      limit: number(limit ?? 0),
    });
    if (limit) {
      meter.setAttribute("aria-valuenow", String(used));
      meter.setAttribute("aria-valuemax", String(limit));
    }
  }

  function drawButton() {
    const { generating, selected, thread, preparing } = S.get();
    const busy = Boolean(generating);
    const model = thread?.model ?? selected;
    fill(send, busy ? icon("stop", "", 14) : icon("send"));
    send.title = busy ? t("composer.stopHint") : t("composer.sendHint");
    send.setAttribute("aria-label", busy ? t("composer.stop") : t("composer.send"));
    send.dataset.busy = busy ? "1" : "";
    /** @type {HTMLButtonElement} */ (send).disabled =
      !busy && (!model || Boolean(preparing) || (!field.value.trim() && !attach.count));
    box.dataset.busy = busy ? "1" : "";
    fill(hint, preparing ? [h("span.lm-spinner"), preparing] : busy ? t("composer.writing") : "");
  }

  S.on(["generating", "selected", "thread", "preparing"], drawButton);
  S.on(["generating", "selected", "thread", "models", "servers"], drawMeter);
  S.on(["language"], words);
  S.onSignal("settings", drawMeter);
  words();
  drawButton();
  drawMeter();
  return {
    el,
    field,
    tools,
    focus: () => field.focus(),
    /** @param {string} text */
    setText(text) {
      field.value = text;
      grow();
      drawButton();
      field.focus();
    },
  };
}
