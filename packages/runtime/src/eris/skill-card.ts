/**
 * The card before a skill is kept (ADR 0851): after "done", or after a yes to "Shall I remember how
 * I did this?". It shows the steps she wrote, each in words; a value that may change each time has
 * "Changes each time" ticked when she guessed so, with the blank's name beside it, and the person
 * turns any value into a blank or back. What she could not write down (a password) is said, not
 * shown. A name is asked for; a time and days are optional, and make a routine that runs it. Keep
 * hands the draft and the choices to `keep`, whose refusal is shown on the card.
 */
import type { Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { dialogBody, dialogFoot, dialogHead } from "../shell/question";
import { erisText } from "./copy";
import { type Draft, withBlank } from "./skill-steps";
import { actText } from "./skill-words";

/** What the person chose on the card besides the steps. */
export interface Choice {
  name: string;
  /** `HH:MM`, when it also runs at a time. */
  at?: string;
  days: "daily" | "weekdays";
}

/** Keep the draft: a refusal to show on the card, or undefined once it is kept. */
export type Keep = (draft: Draft, choice: Choice) => Promise<string | undefined>;

export interface SkillCard {
  open(draft: Draft): void;
  dispose(): void;
}

export function skillCard(root: HTMLElement, ctx: Pick<ShellCtx, "store">, keep: Keep): SkillCard {
  const lang = (): Language => ctx.store.get().lang;
  const tr = (key: Parameters<typeof erisText>[1], params?: Record<string, string | number>) =>
    erisText(lang(), key, params);
  let draft: Draft | undefined;

  const title = h("h2", { id: "eris-skill-heading", class: "desk-dialog-title" });
  const hint = h("p", { class: "desk-hint" });
  const nameLabel = h("span");
  const name = h("input", {
    class: "desk-field",
    "data-key": "eris-skill-name",
    maxlength: "60",
    autocomplete: "off",
  });
  const steps = h("ol", { class: "eris-skill-steps" });
  const left = h("p", { class: "desk-hint", "data-key": "eris-skill-left" });
  const timeLabel = h("span");
  const time = h("input", {
    class: "desk-field",
    type: "time",
    "data-key": "eris-skill-time",
  });
  const daily = h("option", { value: "daily" });
  const weekdays = h("option", { value: "weekdays" });
  const days = h("select", { class: "desk-field", "data-key": "eris-skill-days" }, daily, weekdays);
  const note = h("p", { class: "eris-skill-note", role: "status" });
  const cancel = h("button", {
    type: "button",
    class: "desk-btn",
    "data-key": "eris-skill-cancel",
    onClick: () => dialog.close(),
  });
  const keepButton = h("button", {
    type: "button",
    class: "desk-btn desk-btn-primary",
    "data-key": "eris-skill-keep",
    onClick: () => void kept(),
  });
  const dialog = h(
    "dialog",
    { class: "dialog desk-dialog eris-skill-card", "aria-labelledby": title.id },
    dialogHead(title, hint),
    dialogBody(
      h("label", { class: "desk-form-field" }, nameLabel, name),
      steps,
      left,
      h("div", { class: "eris-skill-when" }, h("label", {}, timeLabel, time), days),
      note,
    ),
    dialogFoot(cancel, keepButton),
  );
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("close", () => {
    draft = undefined;
    dialog.remove();
  });

  /** One step: its words, and for a value whether it changes each time and the blank's name. */
  const row = (shown: Draft, i: number) => {
    const step = shown.steps[i];
    if (!step) return null;
    const words = h("span", { class: "eris-skill-step" }, actText(step, lang()));
    if (step.act !== "set") return h("li", { "data-step": String(i) }, words);
    const blankName = h("input", {
      class: "desk-field",
      "aria-label": tr("skill.card.blankName"),
      "data-key": `eris-skill-blank-${i}`,
      maxlength: "40",
      hidden: !step.blank,
      onChange: () => {
        if (draft && blankName.value.trim()) draft = withBlank(draft, i, blankName.value.trim());
        draw();
      },
    });
    blankName.value = step.blank ?? step.title ?? "";
    const changes = h("input", {
      type: "checkbox",
      class: "desk-check",
      "data-key": `eris-skill-changes-${i}`,
      onChange: () => {
        if (!draft) return;
        const named = blankName.value.trim() || tr("skill.blank.text");
        draft = withBlank(draft, i, changes.checked ? named : undefined);
        draw();
      },
    });
    changes.checked = Boolean(step.blank);
    return h(
      "li",
      { "data-step": String(i) },
      words,
      h("label", { class: "desk-choice" }, changes, h("span", {}, tr("skill.card.changes"))),
      blankName,
    );
  };

  function draw() {
    if (!draft) return;
    const shown = draft;
    title.textContent = tr("skill.card.title");
    hint.textContent = tr("skill.card.hint");
    nameLabel.textContent = tr("skill.card.name");
    name.placeholder = tr("skill.card.namePlaceholder");
    left.hidden = shown.left === 0;
    left.textContent = tr("skill.card.left", { count: shown.left });
    timeLabel.textContent = tr("skill.card.time");
    daily.textContent = tr("skill.card.daily");
    weekdays.textContent = tr("skill.card.weekdays");
    cancel.textContent = tr("skill.card.cancel");
    keepButton.textContent = tr("skill.card.keep");
    render(steps, () => shown.steps.map((_, i) => row(shown, i)));
  }

  const kept = async () => {
    if (!draft) return;
    const choice: Choice = {
      name: name.value.trim(),
      ...(time.value ? { at: time.value } : {}),
      days: days.value === "weekdays" ? "weekdays" : "daily",
    };
    keepButton.disabled = true;
    const refused = await keep(draft, choice).catch(() => tr("skill.card.failed"));
    keepButton.disabled = false;
    if (refused) note.textContent = refused;
    else dialog.close();
  };

  return {
    open(next) {
      draft = next;
      name.value = "";
      time.value = "";
      note.textContent = "";
      if (!dialog.open) {
        root.append(dialog);
        dialog.showModal();
      }
      draw();
      name.focus();
    },
    dispose() {
      dialog.remove();
    },
  };
}
