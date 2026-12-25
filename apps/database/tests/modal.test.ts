// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { modal } from "../ui/modal.js";

// A form of the page or of a feature in the kit's dialog: its title and hint at the head, its
// buttons at the foot, the rest between them, and Escape for whoever drew it.
const FORM = `<form id="f" class="dialog wide" hidden aria-labelledby="t">
  <h2 id="t">Back up <b>Shop</b></h2>
  <p class="hint">17.2 on db.example</p>
  <label>Format <select><option>Custom</option></select></label>
  <p class="hint">One file, compressed.</p>
  <p class="buttons"><button type="button">Cancel</button><button type="submit">Back up</button></p>
</form>`;

function mount(html = FORM) {
  document.body.innerHTML = `<main>${html}</main>`;
  const form = document.querySelector("form") as HTMLFormElement;
  const leave = vi.fn();
  return { form, leave, box: modal(document, form, leave) };
}
const text = (selector: string) =>
  [...document.querySelectorAll(selector)].map((el) => el.textContent);

describe("a form in a dialog", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("puts the title and the hint under it at the head and the buttons at the foot", () => {
    const { box, form } = mount();
    expect(box.dialog.parentElement?.tagName).toBe("MAIN");
    expect(box.dialog.className).toBe("desk-dialog is-wide");
    expect(box.dialog.getAttribute("aria-labelledby")).toBe("t");
    expect(form.hasAttribute("aria-labelledby")).toBe(false);
    expect(form.hidden).toBe(false);
    expect(text(".desk-dialog-head :is(h2, .hint)")).toEqual([
      "Back up Shop",
      "17.2 on db.example",
    ]);
    expect(text(".desk-dialog-body > .hint")).toEqual(["One file, compressed."]);
    expect(text(".desk-dialog-foot > button")).toEqual(["Cancel", "Back up"]);
    expect(document.querySelector(".buttons")).toBeNull();
  });

  it("opens and closes, and stays as it is when told twice", () => {
    const { box } = mount();
    expect(box.shown()).toBe(false);
    box.show();
    box.show();
    expect(box.shown()).toBe(true);
    box.hide();
    box.hide();
    expect(box.shown()).toBe(false);
  });

  it("leaves on Escape, except where a list or what is in it took the key", () => {
    const { box, leave } = mount();
    const press = (at: Element | null) => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      at?.dispatchEvent(event);
      return event;
    };
    box.show();
    press(document.querySelector("select"));
    const label = document.querySelector("label");
    label?.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    press(label);
    expect(leave).not.toHaveBeenCalled();
    expect(press(label).defaultPrevented).toBe(true);
    expect(leave).toHaveBeenCalledOnce();
    // The browser's own way to close one is the same: it asks, and closes nothing by itself.
    const cancel = new Event("cancel", { cancelable: true });
    box.dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(leave).toHaveBeenCalledTimes(2);
    expect(box.shown()).toBe(true);
  });

  it("takes a form that is not in the page yet, without a hint or a button", () => {
    const form = document.createElement("form");
    form.setAttribute("aria-label", "Sheet");
    form.innerHTML = "<h2>Sheet</h2><label>Name <input /></label>";
    const { dialog } = modal(document, form, () => {});
    expect(dialog.getAttribute("aria-label")).toBe("Sheet");
    expect(dialog.querySelector(".desk-dialog-head h2")?.textContent).toBe("Sheet");
    expect(dialog.querySelector(".desk-dialog-body input")).not.toBeNull();
    expect(dialog.querySelector(".desk-dialog-foot")).toBeNull();
  });
});
