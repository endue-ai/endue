// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { h } from "./dom";
import { mountQuestions } from "./question";

afterEach(() => document.body.replaceChildren());

/** A shell with a button behind the question, and a question with one answer. */
function desk() {
  const behind = h("button", { type: "button" }, "Behind");
  const slot = h("div", {});
  document.body.append(h("div", { class: "shell" }, behind, slot));
  const closed = vi.fn();
  const questions = mountQuestions(slot, () => behind, closed);
  const ask = (title: string, body = [h("p", {}, "Why")]) => {
    const yes = h("button", { class: "desk-btn desk-btn-primary", type: "submit" }, "Yes");
    const submit = vi.fn();
    questions.ask({ id: "asked", title, body, actions: [yes], submit }, yes);
    return { yes, submit };
  };
  return { behind, slot, closed, questions, ask };
}
const open = () => [...document.querySelectorAll<HTMLElement>('.scrim > .dialog[role="dialog"]')];
const parts = (el: Element | undefined) => [...(el?.children ?? [])].map((part) => part.className);

it("draws the kit's dialog on the shell's scrim, named by its title, with the focus in it", () => {
  const { behind, ask } = desk();
  const { yes } = ask("Remove it?");
  const [dialog] = open();
  expect(dialog?.getAttribute("aria-labelledby")).toBe("asked");
  expect(document.getElementById("asked")?.textContent).toBe("Remove it?");
  expect(parts(dialog)).toEqual(["desk-dialog-head", "desk-dialog-body", "desk-dialog-foot"]);
  expect(document.activeElement).toBe(yes);
  expect(behind.inert).toBe(true);
});

it("leaves the body out of a question its title says whole", () => {
  desk().ask("Restore it?", []);
  expect(parts(open()[0])).toEqual(["desk-dialog-head", "desk-dialog-foot"]);
});

it("asks one thing at a time, and tells nobody that the first one closed", () => {
  const { ask, closed } = desk();
  ask("First?");
  ask("Second?");
  expect(open().map((dialog) => dialog.querySelector("h2")?.textContent)).toEqual(["Second?"]);
  expect(closed).not.toHaveBeenCalled();
});

it("takes Escape and a press on the scrim as a no, and a press inside as nothing", () => {
  const { behind, slot, ask, closed } = desk();
  behind.focus();
  const first = ask("First?");
  open()[0]?.click();
  expect(open()).toHaveLength(1);
  first.yes.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(open()).toHaveLength(0);
  expect(document.activeElement).toBe(behind);
  expect(behind.inert).toBeFalsy();
  const second = ask("Second?");
  slot.querySelector<HTMLElement>(".scrim")?.click();
  expect(open()).toHaveLength(0);
  expect(closed).toHaveBeenCalledTimes(2);
  expect(first.submit).not.toHaveBeenCalled();
  expect(second.submit).not.toHaveBeenCalled();
});

it("hands the answer over and leaves it to the asker to close", () => {
  const { behind, questions, ask } = desk();
  const { yes, submit } = ask("Go on?");
  yes.click();
  expect(submit).toHaveBeenCalledOnce();
  expect(open()).toHaveLength(1);
  questions.close();
  expect(open()).toHaveLength(0);
  expect(document.activeElement).toBe(behind);
});

it("gives the focus to what stands in for a control that a draw took away", () => {
  const { behind, slot, questions, ask } = desk();
  const gone = h("button", { type: "button" }, "Gone");
  slot.before(gone);
  gone.focus();
  ask("Remove it?");
  gone.remove();
  questions.close();
  expect(document.activeElement).toBe(behind);
});
