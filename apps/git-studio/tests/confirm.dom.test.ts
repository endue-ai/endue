// @vitest-environment jsdom
// What takes something away is pressed on purpose (C-02): a danger confirmation starts on Cancel. A
// form starts in its first field, and says what is missing where it was asked.
import { afterEach, describe, expect, it } from "vitest";
import { confirmDialog } from "../../../packages/ui/src/index";
import { ask } from "../ui/overlay.js";
import { useEnglish, words } from "./words";

useEnglish();

afterEach(() => document.body.replaceChildren());

const enter = (target: Element, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...init }));
const open = () => document.querySelector("dialog[open]");

describe("a confirmation", () => {
  it("that discards starts on Cancel, and Enter there does not discard", async () => {
    const answer = confirmDialog({ title: "Discard changes?", action: "Discard", danger: true });
    const cancel = document.activeElement as HTMLButtonElement;
    expect(cancel.textContent).toBe(words("dialog.cancel"));
    enter(cancel);
    expect(open()).not.toBeNull();
    cancel.click();
    await expect(answer).resolves.toBe(false);
  });
});

describe("a form that asks", () => {
  const NAME = { name: "name", label: "Name", value: "feature" };

  it("starts in its first field, and Enter there sends it", async () => {
    const answer = ask({
      title: "New branch",
      action: "Create",
      fields: [NAME, { name: "switch", label: "Switch to it", kind: "check", value: true }],
    });
    const field = document.activeElement as HTMLInputElement;
    expect([field.tagName, field.value, field.selectionEnd]).toEqual(["INPUT", "feature", 7]);
    enter(field);
    await expect(answer).resolves.toEqual({ name: "feature", switch: true });
    expect(open()).toBeNull();
  });

  it("stays and says what is missing, and closed without an answer it is null", async () => {
    const answer = ask({
      title: "New branch",
      action: "Create",
      fields: [{ ...NAME, value: "" }],
      check: ({ name }) => (name ? null : "Name the branch."),
    });
    enter(document.activeElement as Element);
    const said = open()?.querySelector('[role="alert"]') as HTMLElement;
    expect([said.textContent, said.hidden]).toEqual(["Name the branch.", false]);
    document.querySelector<HTMLButtonElement>("dialog .desk-dialog-foot button")?.click();
    await expect(answer).resolves.toBeNull();
  });

  it("takes Enter in a text of several lines as a line, and with Cmd or Ctrl as the answer", async () => {
    const answer = ask({
      title: "Publish a release",
      action: "Publish",
      fields: [{ name: "notes", label: "Notes", kind: "textarea", value: "First" }],
    });
    enter(document.activeElement as Element);
    expect(open()).not.toBeNull();
    enter(document.activeElement as Element, { metaKey: true });
    await expect(answer).resolves.toEqual({ notes: "First" });
  });
});
