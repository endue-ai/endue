// The talk line of the desk's frame: Eris's place and, right of it, the line the person talks to her
// in. From the first task on the person answers her there, as on the desk itself, so the first run
// teaches the one place they will type in afterwards (ADR 0997). Asleep the line only says what it is
// for and takes no key; a question wakes it with its own name and an example, and Enter answers.
// No import of the director, which reads the window: the steps below load without a page.
import { t } from "./words.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The longest answer the line takes. */
export const MAX_ANSWER = 80;

/** The bottom of the frame: Eris's place left of the talk line, as the shell's composer has it. */
export function dock() {
  const box = element("div", "dock");
  const talk = element("form", "talk");
  talk.dataset.asleep = "";
  const input = element("input", "desk-field talk-input");
  Object.assign(input, {
    type: "text",
    autocomplete: "off",
    maxLength: MAX_ANSWER,
    disabled: true,
    placeholder: t("frame.talk"),
  });
  input.setAttribute("aria-label", t("frame.talk"));
  const keys = element("kbd", "desk-kbd talk-keys", "↩");
  keys.setAttribute("aria-hidden", "true");
  // What she hears while the microphone is on is said to a screen reader; the field shows the words.
  const status = element("span", "sr-only talk-status");
  status.setAttribute("role", "status");
  talk.append(input, keys, status);
  box.append(element("div", "slot eris-slot"), talk);
  return box;
}

/** The line in `frame`, or null before the frame stands. */
export function lineOf(frame) {
  const form = frame?.querySelector("form.talk");
  const input = form?.querySelector("input");
  const status = form?.querySelector(".talk-status");
  return form && input && status ? { form, input, status } : null;
}

/**
 * Wake the line for one question: it is named `label`, holds `placeholder` as an example, takes the
 * focus and gives what was typed to `answer` on Enter. Returns the function that puts it back to
 * sleep, which is safe to call twice.
 * @param {{ form: HTMLFormElement, input: HTMLInputElement, status: HTMLElement }} line
 * @param {{ label: string, placeholder: string, answer(value: string): void }} question
 */
export function wake(line, { label, placeholder, answer }) {
  const { form, input, status } = line;
  const submit = (event) => {
    event.preventDefault();
    answer(input.value);
  };
  form.addEventListener("submit", submit);
  delete form.dataset.asleep;
  input.disabled = false;
  input.value = "";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", label);
  input.focus();
  let asleep = false;
  return () => {
    if (asleep) return;
    asleep = true;
    form.removeEventListener("submit", submit);
    form.dataset.asleep = "";
    delete form.dataset.hearing;
    status.textContent = "";
    input.value = "";
    input.disabled = true;
    input.placeholder = t("frame.talk");
    input.setAttribute("aria-label", t("frame.talk"));
  };
}

/** While she hears words the line shows them and says so; `said` empty ends it. */
export function hearing(line, said) {
  if (said) {
    line.input.value = said.slice(0, MAX_ANSWER);
    line.form.dataset.hearing = "";
    line.status.textContent = t("form.hearing");
  } else {
    delete line.form.dataset.hearing;
    line.status.textContent = "";
  }
}
