/**
 * Settings › Eris voice › When she speaks (ADR 0630): the attention state now in one sentence with
 * where sound goes, a switch per signal (a signal this computer cannot tell says so), the away time
 * (ADR 0631), what shows over other apps while the screen is shared, and the timing notes with
 * Forget (ADR 0632). Each row reads and writes the desk setting the core reads; the state follows
 * the core's attention.changed while the window is open.
 */
import type { AttentionState, BridgeClient, Language } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type AttentionCopy, attentionText, signalText } from "./copy";
import {
  AWAY_AFTER,
  AWAY_CHOICES,
  SIGNALS,
  switchKey,
  WHILE_SHARING,
  WHILE_SHARING_CHOICES,
} from "./settings";
import { Attention, followAttention } from "./state";

export interface AttentionRowsOptions {
  settings: Settings;
  bridge?: Pick<BridgeClient, "call" | "onEvent">;
  language: Language;
}

/** The sentence that says what she does now, and where sound goes when the OS says. */
export function nowLine(lang: Language, state: AttentionState | undefined): string {
  if (!state) return attentionText(lang, "now.unknown");
  const sound = state.output ? ` ${attentionText(lang, `output.${state.output}`)}` : "";
  if (state.voice) return attentionText(lang, "now.open") + sound;
  const why = state.active
    .filter((s) => s !== "idle")
    .map((s) => signalText(lang, s))
    .join(", ");
  return attentionText(lang, "now.quiet", { why }) + sound;
}

export function attentionRows(options: AttentionRowsOptions): { el: HTMLElement; dispose(): void } {
  const { settings, language: lang } = options;
  const tr = (key: AttentionCopy) => attentionText(lang, key);
  const attention = new Attention();
  let read = false;
  const status = h("p", { role: "status", "data-key": "attention-now" });
  const hints = new Map<string, HTMLElement>();
  const switches = new Map<string, HTMLInputElement>();
  const rows: HTMLElement[] = [];
  for (const signal of SIGNALS) {
    const key = switchKey(signal);
    const toggle = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": signalText(lang, signal),
      "data-key": `attention-${signal}`,
      onChange: () => settings.set(key, toggle.checked),
    });
    toggle.checked = settings.get<unknown>(key) !== false;
    switches.set(key, toggle);
    const hint = h("p", {}, attentionText(lang, `hint.${signal}`));
    hints.set(signal, hint);
    rows.push(
      h(
        "div",
        { class: "settings-row", "data-setting": key },
        h("div", { class: "settings-row-label" }, h("span", {}, signalText(lang, signal)), hint),
        toggle,
      ),
    );
  }
  const away = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("awayAfter"),
      "data-key": "attention-away-after",
      onChange: () => settings.set(AWAY_AFTER, Number(away.value)),
    },
    AWAY_CHOICES.map((count) =>
      h("option", { value: String(count) }, attentionText(lang, "minutes", { count })),
    ),
  );
  const awayOf = () => {
    const minutes = settings.get<unknown>(AWAY_AFTER);
    return String(typeof minutes === "number" ? minutes : 5);
  };
  away.value = awayOf();
  rows.push(
    h(
      "div",
      { class: "settings-row", "data-setting": AWAY_AFTER },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, tr("awayAfter")),
        h("p", {}, tr("awayAfterHint")),
      ),
      away,
    ),
  );
  const sharing = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("whileSharing"),
      "data-key": "attention-while-sharing",
      onChange: () => settings.set(WHILE_SHARING, sharing.value),
    },
    WHILE_SHARING_CHOICES.map((choice) =>
      h("option", { value: choice }, tr(`whileSharing.${choice}`)),
    ),
  );
  const sharingOf = () => (settings.get<unknown>(WHILE_SHARING) === "hud" ? "hud" : "nothing");
  sharing.value = sharingOf();
  rows.push(
    h(
      "div",
      { class: "settings-row", "data-setting": WHILE_SHARING },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, tr("whileSharing")),
        h("p", {}, tr("whileSharingHint")),
      ),
      sharing,
    ),
  );
  rows.push(notesRow(lang, options.bridge));
  const draw = () => {
    const state = read ? attention.now() : undefined;
    status.textContent = nowLine(lang, state);
    for (const signal of SIGNALS) {
      const hint = hints.get(signal);
      if (!hint) continue;
      const unknown = state?.unknown.includes(signal) ?? false;
      hint.textContent = attentionText(lang, `hint.${signal}`);
      if (unknown) hint.textContent += ` ${tr("unknown")}`;
    }
  };
  const take = (state: AttentionState) => {
    read = true;
    attention.take(state);
    draw();
  };
  const offs = [
    options.bridge ? followAttention({ take }, options.bridge) : () => {},
    settings.onChange((keys) => {
      for (const [key, toggle] of switches)
        if (keys.includes(key)) toggle.checked = settings.get<unknown>(key) !== false;
      if (keys.includes(WHILE_SHARING)) sharing.value = sharingOf();
      if (keys.includes(AWAY_AFTER)) away.value = awayOf();
    }),
  ];
  draw();
  const el = h(
    "section",
    { class: "settings-group", "data-setting": "eris-attention" },
    h("h3", {}, tr("title")),
    h("p", { class: "settings-description" }, tr("hint")),
    status,
    h("div", { class: "settings-group-rows" }, rows),
  );
  return {
    el,
    dispose: () => {
      for (const off of offs) off();
    },
  };
}

/** How many timing notes there are, and Forget them (ADR 0632). */
function notesRow(lang: Language, bridge: AttentionRowsOptions["bridge"]): HTMLElement {
  const tr = (key: AttentionCopy, count?: number) =>
    attentionText(lang, key, count === undefined ? undefined : { count });
  const count = h("span", { "data-key": "attention-notes" });
  const forget = h(
    "button",
    {
      type: "button",
      class: "btn btn-xs btn-outline",
      "data-key": "attention-forget",
      onClick: () => {
        forget.disabled = true;
        void bridge?.call("attention.forget", {}).then(
          () => show(0),
          () => show(kept),
        );
      },
    },
    tr("forget"),
  );
  let kept = 0;
  const show = (n: number) => {
    kept = n;
    count.textContent = n > 0 ? tr("notes.count", n) : tr("notes.none");
    forget.disabled = n === 0;
  };
  show(0);
  void bridge
    ?.call("attention.notes", {})
    .then(({ notes }) => show(notes.length))
    .catch(() => {});
  return h(
    "div",
    { class: "settings-row", "data-setting": "eris-attention-notes" },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, tr("notes")),
      h("p", {}, tr("notesHint"), " ", count),
    ),
    forget,
  );
}
