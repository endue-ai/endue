// @vitest-environment jsdom
// What takes something away is pressed on purpose (C-02): a danger confirmation without a field
// starts on Cancel, and Enter on a focused button is that button's, never the dialog's submit.
import { afterEach, describe, expect, it } from "vitest";
import { ask, confirm } from "../ui/overlay.js";
import { useEnglish, words } from "./words";

useEnglish();

afterEach(() => document.body.replaceChildren());

const enter = (target: Element) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

describe("a confirmation", () => {
  it("that discards starts on Cancel, and Enter there does not discard", async () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const answer = confirm(layer, { title: "Discard changes?", confirm: "Discard", danger: true });
    const cancel = document.activeElement as HTMLButtonElement;
    expect(cancel.textContent).toBe(words("dialog.cancel"));
    enter(cancel);
    expect(layer.querySelector(".dialog")).not.toBeNull();
    cancel.click();
    await expect(answer).resolves.toBe(false);
  });

  it("keeps Enter from a button behind it, and never discards from there", async () => {
    const page = document.createElement("button");
    let pressed = 0;
    page.addEventListener("keydown", () => {
      pressed += 1;
    });
    const layer = document.createElement("div");
    document.body.append(page, layer);
    const answer = confirm(layer, { title: "Discard changes?", confirm: "Discard", danger: true });
    page.focus();
    enter(page);
    expect(pressed).toBe(0);
    expect(layer.querySelector(".dialog")).not.toBeNull();
    (layer.querySelector(".dialog-actions button") as HTMLButtonElement).click();
    await expect(answer).resolves.toBe(false);
  });

  it("that discards nothing starts on its action, and Enter in a field submits", async () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const answer = ask(layer, {
      title: "New branch",
      confirm: "Create",
      fields: [{ name: "name", label: "Name", value: "feature" }],
    });
    const field = document.activeElement as HTMLInputElement;
    expect(field.tagName).toBe("INPUT");
    enter(field);
    await expect(answer).resolves.toEqual({ name: "feature" });
  });
});
