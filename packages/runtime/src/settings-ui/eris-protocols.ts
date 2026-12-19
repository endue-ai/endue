/**
 * Settings › Eris voice › Your phrases (ADR 0622): the protocols the person taught Eris, a card
 * each: the phrase, its steps one per line in the person's words (`stepText`), "Mine wins" where
 * the phrase says what a built-in command or a shortcut's phrase says, and Forget; Add opens an
 * empty card, kept once it holds a phrase and its steps. An edit or a new phrase is read
 * as a teaching is (`stepOf`) and kept only as a teaching would be: a phrase under 60 characters
 * that is none of her own words and no other phrase, 1 to 16 steps, and no clash unless it wins.
 * What the setting holds that is not well formed is not listed, and goes at the next write. A
 * skill's steps on the computer (ADR 0833) are listed as words and kept as they are: only its
 * phrase is edited here.
 */
import type { Commands } from "../commands";
import { type Known, refusalOf, stepOf, stepText } from "../eris/protocol-teach";
import {
  MAX_PHRASES,
  PROTOCOLS,
  type Protocol,
  phraseKey,
  protocolsOf,
  VOICE_KNOWS,
} from "../eris/protocols";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The routines and agents the phrases already name, so an edited step is read as theirs. */
function knownOf(protocols: readonly Protocol[]): Known {
  const steps = protocols.flatMap((p) => p.steps);
  return {
    routines: steps.flatMap((s) => (s.kind === "routine" ? [{ id: s.id, name: s.name }] : [])),
    agents: steps.flatMap((s) =>
      s.kind === "agent" ? [{ source: s.source, id: s.agent, name: s.name }] : [],
    ),
  };
}

export function mountProtocolSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  commands: Pick<Commands, "has" | "run">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const list = () => protocolsOf(settings.get<unknown>(PROTOCOLS, []));
  /** Whether the core hears `phrase` as a built-in command or a chosen shortcut's phrase. */
  const clashes = async (phrase: string) => {
    if (!commands.has(VOICE_KNOWS)) return false;
    const knows = (await commands
      .run(VOICE_KNOWS, { text: phrase, lang: language })
      .catch(() => undefined)) as { command?: boolean; shortcut?: string } | undefined;
    return knows?.command === true || Boolean(knows?.shortcut);
  };

  /** A phrase's card; with no phrase yet, a new one that Forget only closes. */
  const card = (kept: Protocol) => {
    const key = phraseKey(kept.phrase);
    const original = kept;
    const skill = original.steps.some((s) => s.kind === "act");
    const note = h("p", { class: "settings-protocol-note", role: "status" });
    const phrase = h("input", {
      class: "input",
      "aria-label": tr("erisProtocolPhrase"),
      "data-key": "eris-protocol-phrase",
      maxlength: "60",
      onChange: () => void save(),
    });
    phrase.value = kept.phrase;
    const steps = h("textarea", {
      class: "input",
      rows: String(Math.min(Math.max(kept.steps.length, 2), 8)),
      "aria-label": tr("erisProtocolSteps"),
      "data-key": "eris-protocol-steps",
      onChange: () => void save(),
    });
    steps.value = kept.steps.map((s) => stepText(s, language)).join("\n");
    steps.readOnly = skill;
    const wins = h("input", {
      type: "checkbox",
      class: "desk-check",
      "data-key": "eris-protocol-wins",
      onChange: () => void save(),
    });
    wins.checked = kept.wins === true;
    const winsRow = h(
      "label",
      { class: "settings-protocol-wins", hidden: kept.wins !== true },
      wins,
      h("span", {}, tr("erisProtocolWins")),
    );
    const forget = h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline",
        "data-key": "eris-protocol-forget",
        onClick: () =>
          settings.set(
            PROTOCOLS,
            list().filter((p) => phraseKey(p.phrase) !== key),
          ),
      },
      tr("erisProtocolForget"),
    );
    const save = async () => {
      const protocols = list();
      const text = phrase.value.trim();
      const lines = skill
        ? [text]
        : steps.value
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
      if (!text || refusalOf({ phrase: text, steps: lines, wins: false })) {
        note.textContent = tr("erisProtocolBad");
        return;
      }
      const next = phraseKey(text);
      if (protocols.some((p) => phraseKey(p.phrase) === next && next !== key)) {
        note.textContent = tr("erisProtocolTaken");
        return;
      }
      const clash = await clashes(text);
      winsRow.hidden = !clash;
      if (clash && !wins.checked) {
        note.textContent = tr("erisProtocolClash");
        return;
      }
      const known = knownOf(protocols);
      const edited: Protocol = {
        phrase: text,
        steps: skill ? original.steps : lines.map((line) => stepOf(line, known)),
        ...(clash ? { wins: true } : {}),
        ...(original.blanks ? { blanks: original.blanks } : {}),
      };
      const kept = protocols.some((p) => phraseKey(p.phrase) === key);
      settings.set(
        PROTOCOLS,
        kept
          ? protocols.map((p) => (phraseKey(p.phrase) === key ? edited : p))
          : [...protocols, edited],
      );
    };
    return h(
      "div",
      { class: "settings-protocol", "data-setting": PROTOCOLS, "data-phrase": key },
      h("div", { class: "settings-protocol-head" }, phrase, forget),
      steps,
      winsRow,
      note,
    );
  };

  const rows = h("div", { class: "settings-group-rows" });
  const show = () => {
    const protocols = list();
    rows.replaceChildren(
      h(
        "div",
        { class: "settings-row" },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisProtocolsTeach")),
          h("p", {}, tr("erisProtocolsHint")),
          protocols.length
            ? null
            : h("p", { "data-key": "eris-protocols-empty" }, tr("erisProtocolsEmpty")),
        ),
      ),
      ...protocols.map(card),
      ...(protocols.length < MAX_PHRASES ? [add] : []),
    );
  };
  const add = h(
    "div",
    { class: "settings-row" },
    h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline",
        "data-key": "eris-protocol-add",
        onClick: () => {
          const blank = card({ phrase: "", steps: [] });
          add.replaceWith(blank);
          blank.querySelector<HTMLInputElement>("input")?.focus();
        },
      },
      tr("erisProtocolAdd"),
    ),
  );
  show();
  const off = settings.onChange((keys) => {
    if (keys.includes(PROTOCOLS)) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-protocols" },
    h("h3", {}, tr("erisProtocols")),
    rows,
  );
  return { el, dispose: off };
}
