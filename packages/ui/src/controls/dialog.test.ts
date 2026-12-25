// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmDialog, openDialog } from "./dialog";

const shown = () => document.querySelector<HTMLDialogElement>("dialog");
const buttons = () => [
  ...(shown()?.querySelectorAll<HTMLElement>(".desk-dialog-foot button") ?? []),
];
const key = (name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.activeElement?.dispatchEvent(event);
  return event;
};
const pressAt = (x: number, y: number) =>
  shown()?.dispatchEvent(new MouseEvent("pointerdown", { clientX: x, clientY: y, bubbles: true }));
const button = (name: string, kind = "") => {
  const made = document.createElement("button");
  made.className = `desk-btn ${kind}`;
  made.textContent = name;
  return made;
};
const field = (type = "text") => Object.assign(document.createElement("input"), { type });

beforeEach(() => {
  document.body.innerHTML = "<button id='from'>From</button>";
  document.getElementById("from")?.focus();
});

describe("a question before something that cannot be undone", () => {
  it("says what goes and what stays, and starts on Cancel", async () => {
    const answer = confirmDialog({
      title: "Delete 12 notes?",
      body: ["They do not go to the bin.", "Their pictures stay."],
      action: "Delete 12 notes",
      danger: true,
    });
    expect(shown()?.getAttribute("role")).toBe("alertdialog");
    const name = document.getElementById(shown()?.getAttribute("aria-labelledby") ?? "");
    expect(name?.textContent).toBe("Delete 12 notes?");
    const about = document.getElementById(shown()?.getAttribute("aria-describedby") ?? "");
    expect([...(about?.children ?? [])].map((p) => p.textContent)).toEqual([
      "They do not go to the bin.",
      "Their pictures stay.",
    ]);
    expect(buttons().map((b) => b.textContent)).toEqual(["Cancel", "Delete 12 notes"]);
    expect(buttons()[1]?.className).toContain("desk-btn-danger");
    expect(document.activeElement).toBe(buttons()[0]);
    // No way to close it but an answer: there is no button at its head.
    expect(shown()?.querySelectorAll("button")).toHaveLength(2);
    buttons()[1]?.click();
    expect(await answer).toBe(true);
    expect(shown()).toBeNull();
    expect(document.activeElement?.id).toBe("from");
  });

  it("starts on its button when nothing is taken away", async () => {
    const answer = confirmDialog({ title: "Start 3 agents?", action: "Start 3 agents" });
    expect(document.activeElement).toBe(buttons()[1]);
    expect(shown()?.hasAttribute("aria-describedby")).toBe(false);
    buttons()[0]?.click();
    expect(await answer).toBe(false);
  });

  it("whatever is not a yes is a no: Escape, a press outside, what it asks about being over", async () => {
    const ask = (signal?: AbortSignal) =>
      confirmDialog({ title: "Go on?", action: "Go on", cancel: "Keep editing", signal });
    let answer = ask();
    expect(buttons()[0]?.textContent).toBe("Keep editing");
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(await answer).toBe(false);

    answer = ask();
    pressAt(0, 0);
    expect(shown()).not.toBeNull();
    pressAt(400, 9);
    expect(await answer).toBe(false);

    const over = new AbortController();
    answer = ask(over.signal);
    over.abort();
    expect(await answer).toBe(false);
    expect(shown()).toBeNull();
    expect(await ask(over.signal)).toBe(false);
    expect(shown()).toBeNull();
  });
});

describe("a dialog", () => {
  it("has its name, a line about it, and a button that closes it; the first field has the focus", () => {
    const closed = vi.fn();
    const name = field();
    const dialog = openDialog({
      title: "New project",
      hint: "In ~/Projects",
      body: name,
      actions: [button("Create", "desk-btn-primary")],
      wide: true,
      closed,
    });
    expect(document.activeElement).toBe(name);
    expect(dialog.element.className).toBe("desk-dialog is-wide");
    expect(dialog.element.querySelector(".desk-hint")?.textContent).toBe("In ~/Projects");
    // A field says what it is itself: only sentences describe the dialog.
    expect(dialog.element.hasAttribute("aria-describedby")).toBe(false);
    const x = dialog.element.querySelector<HTMLElement>(".desk-dialog-head button");
    expect(x?.getAttribute("aria-label")).toBe("Close");
    x?.click();
    expect(shown()).toBeNull();
    dialog.close();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("a name to change is replaced as it is typed: the first field's text is selected", () => {
    const name = Object.assign(field(), { value: "Shop API" });
    openDialog({ title: "Rename", body: [name, field()] });
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 8]);
  });

  it("is not lost to a press outside once something was typed", () => {
    const name = field();
    openDialog({ title: "Rename", body: name });
    name.dispatchEvent(new Event("input", { bubbles: true }));
    pressAt(400, 9);
    expect(shown()).not.toBeNull();
    key("Escape");
    expect(shown()).toBeNull();
  });

  it("Enter in a field presses the last button, not while a syllable is being composed", () => {
    const press = vi.fn();
    const save = button("Save", "desk-btn-primary");
    save.addEventListener("click", press);
    openDialog({ title: "Rename", body: field(), actions: [button("Cancel"), save] });
    key("Enter", { isComposing: true });
    expect(press).not.toHaveBeenCalled();
    key("Enter");
    expect(press).toHaveBeenCalledOnce();
    // A button answers Enter itself.
    save.focus();
    key("Enter");
    expect(press).toHaveBeenCalledOnce();
  });

  it("Enter never takes something away, and a form of its own keeps its Enter", () => {
    const press = vi.fn();
    const remove = button("Delete", "desk-btn-danger");
    remove.addEventListener("click", press);
    const dialog = openDialog({ title: "Delete Mira?", body: field(), actions: [remove] });
    key("Enter");
    expect(press).not.toHaveBeenCalled();
    dialog.close();

    const form = document.createElement("form");
    form.append(field());
    openDialog({ title: "Search", body: form, actions: [remove] });
    expect(key("Enter").defaultPrevented).toBe(false);
  });

  it("a file field's own cancel does not close it", () => {
    const file = field("file");
    const { element } = openDialog({ title: "Attach", body: file });
    file.dispatchEvent(new Event("cancel", { bubbles: true }));
    expect(shown()).toBe(element);
    element.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(shown()).toBeNull();
  });
});

describe("in an engine with dialogs of its own", () => {
  const own = HTMLDialogElement.prototype;
  afterEach(() => {
    for (const name of ["showModal", "close"] as const) Reflect.deleteProperty(own, name);
  });

  it("is modal, and leaves Escape to the browser", () => {
    own.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    own.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
    const { close } = openDialog({ title: "Search", body: field() });
    expect(own.showModal).toHaveBeenCalledOnce();
    expect(key("Escape").defaultPrevented).toBe(false);
    expect(shown()).not.toBeNull();
    close();
    expect(own.close).toHaveBeenCalledOnce();
    expect(shown()).toBeNull();
  });
});
