// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDelete } from "../ui/delete-question.js";
import "./english";

// The question before an agent goes: it waits for the name, says so while the agent is on its way
// out, and tells the app once when the answer is no.
afterEach(() => {
  document.body.innerHTML = "";
});

const NAME = "아주 긴 이름의 <b>에이전트</b>, the one that answers every channel";

function ask(name = "Miso") {
  const actions = { confirmDelete: vi.fn(), cancelDelete: vi.fn() };
  const question = askDelete(document, name, actions);
  const dialog = document.querySelector("dialog[open]") as HTMLDialogElement;
  const typed = dialog.querySelector("input") as HTMLInputElement;
  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>(".desk-dialog-foot button")];
  const [cancel, remove] = buttons as [HTMLButtonElement, HTMLButtonElement];
  const type = (text: string) => {
    typed.value = text;
    typed.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const enter = () =>
    typed.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  return { ...actions, question, dialog, typed, cancel, remove, type, enter };
}

describe("deleting an agent", () => {
  it("waits for the name as it is written, then a press or Enter deletes", () => {
    const { dialog, typed, remove, type, enter, confirmDelete } = ask();
    expect(dialog.querySelector("h2")?.textContent).toBe("Delete this agent?");
    expect(document.activeElement).toBe(typed);
    expect(remove.disabled).toBe(true);
    for (const wrong of ["miso", "Mis", ""]) {
      type(wrong);
      expect(remove.disabled, wrong).toBe(true);
      enter();
    }
    expect(confirmDelete).not.toHaveBeenCalled();
    type("Miso");
    expect(remove.disabled).toBe(false);
    remove.click();
    enter();
    expect(confirmDelete.mock.calls).toEqual([["Miso"], ["Miso"]]);
  });

  it("names the agent as text, whatever its name holds", () => {
    const { dialog, type, remove } = ask(NAME);
    expect(dialog.querySelector("strong")?.textContent).toBe(NAME);
    expect(dialog.querySelector("b")).toBeNull();
    type(` ${NAME} `);
    expect(remove.disabled).toBe(false);
  });

  it("says that the agent is being deleted, and takes the word back when it was not", () => {
    const { question, remove, type, confirmDelete } = ask();
    type("Miso");
    question.saving(true);
    expect([remove.textContent, remove.getAttribute("aria-busy")]).toEqual(["Deleting…", "true"]);
    remove.click();
    expect(confirmDelete).not.toHaveBeenCalled();
    question.saving(false);
    expect([remove.textContent, remove.getAttribute("aria-busy")]).toEqual(["Delete", "false"]);
    remove.click();
    expect(confirmDelete).toHaveBeenCalledOnce();
  });

  it("tells the app when the answer is no, and not when the app closes it", () => {
    const no = ask();
    no.cancel.click();
    expect(no.cancelDelete).toHaveBeenCalledOnce();
    expect(document.querySelector("dialog")).toBeNull();
    const gone = ask();
    gone.question.close();
    expect(gone.cancelDelete).not.toHaveBeenCalled();
    expect(document.querySelector("dialog")).toBeNull();
  });
});
