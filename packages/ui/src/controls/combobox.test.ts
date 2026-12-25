// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type ComboboxOptions, combobox, fitting } from "./combobox";

const field = () => document.querySelector("input") as HTMLInputElement;
const list = () => document.querySelector('[role="listbox"]') as HTMLUListElement;
const rows = () => [...list().querySelectorAll('[role="option"]')].map((row) => row.textContent);
const active = () => {
  const id = field().getAttribute("aria-activedescendant");
  return id && document.getElementById(id)?.textContent;
};
const press = (key: string, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  return field().dispatchEvent(event);
};
const type = (text: string) => {
  field().value = text;
  field().dispatchEvent(new InputEvent("input", { bubbles: true }));
};
const zones = ["Asia/Seoul", "Asia/Tokyo", "America/New_York", "Europe/Paris"];
const make = (options: ComboboxOptions = {}) =>
  combobox(field(), { options: zones.map((value) => ({ value })), ...options });

beforeEach(() => {
  document.body.innerHTML = `<label>Time zone <input class="desk-field" /></label>`;
});

describe("what fits the words typed", () => {
  it("begins with what begins so, then has what holds it, whatever the case or the width", () => {
    const options = [
      { value: "main" },
      { value: "fix/Main-menu" },
      { value: "b1", label: "Release", note: "main" },
      { value: "한글 이름" },
    ];
    const values = (typed: string) => fitting(options, typed).map((o) => o.value);
    expect(values("MAIN")).toEqual(["main", "b1", "fix/Main-menu"]);
    // Full-width letters, as an input method writes them, are the same letters.
    expect(values("ｍａｉｎ")).toEqual(["main", "b1", "fix/Main-menu"]);
    expect(values("이름")).toEqual(["한글 이름"]);
    // A syllable still being written fits the one it becomes, and an accent need not be typed.
    expect(values("이르")).toEqual(["한글 이름"]);
    expect(fitting([{ value: "Zürich" }], "zur")).toHaveLength(1);
    expect(values("  ")).toHaveLength(4);
    expect(values("nothing")).toEqual([]);
  });

  it("is never more than a hundred rows", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ value: `table_${i}` }));
    expect(fitting(many, "")).toHaveLength(100);
    expect(fitting(many, "table_4999")).toEqual([{ value: "table_4999" }]);
  });
});

describe("a field with a list", () => {
  it("a press on a row is the row's alone, though the label is around both", () => {
    make();
    const pressed = vi.fn();
    field().addEventListener("click", pressed);
    field().click();
    (list().children[1] as HTMLElement).click();
    expect(field().value).toBe("Asia/Tokyo");
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(list().hidden).toBe(true);
  });

  it("is a combobox by name, closed until it is pressed or typed in", () => {
    make();
    expect(field().getAttribute("role")).toBe("combobox");
    expect(field().getAttribute("aria-controls")).toBe(list().id);
    expect(field().parentElement?.className).toBe("desk-combo");
    expect(list().hidden).toBe(true);
    // The list is named as its field is, without the rows a label around both has in it by then.
    for (const _ of ["open", "close", "open again"]) field().click();
    expect(list().getAttribute("aria-label")).toBe("Time zone");
    expect(list().hidden).toBe(false);
    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toEqual(zones);
    field().click();
    expect(list().hidden).toBe(true);
    type("par");
    expect(rows()).toEqual(["Europe/Paris"]);
  });

  it("moves through the rows with the arrows, wrapping, and takes one with Enter", () => {
    const picked = vi.fn();
    const changed = vi.fn();
    make({ picked });
    field().addEventListener("change", changed);
    expect(press("ArrowDown")).toBe(false);
    expect(active()).toBe("Asia/Seoul");
    press("ArrowUp");
    expect(active()).toBe("Europe/Paris");
    press("ArrowDown");
    press("ArrowDown");
    expect(active()).toBe("Asia/Tokyo");
    expect(press("Enter")).toBe(false);
    expect(field().value).toBe("Asia/Tokyo");
    expect(changed).toHaveBeenCalledOnce();
    expect(picked).toHaveBeenCalledWith({ value: "Asia/Tokyo" });
    // Taking one is no typing: the list stays closed, and Enter is the form's again.
    expect(list().hidden).toBe(true);
    expect(press("Enter")).toBe(true);
    field().click();
    expect(list().querySelector('[aria-selected="true"]')?.textContent).toBe("Asia/Tokyo");
  });

  it("completes the last of several values and leaves the others", () => {
    const people = ['"Seo, Mina" <mina@example.com>', "Pip Lee <pip@example.com>"];
    make({ options: people.map((value) => ({ value })), separator: "," });
    type("mina@");
    press("ArrowDown");
    press("Enter");
    // The comma in a quoted name is the name's own.
    expect(field().value).toBe(people[0]);
    field().click();
    expect(list().querySelector('[aria-selected="true"]')?.textContent).toBe(people[0]);
    type(`${people[0]}, pi`);
    expect(rows()).toEqual([people[1]]);
    press("ArrowDown");
    press("Enter");
    expect(field().value).toBe(people.join(", "));
  });

  it("leaves Enter to the form until a row is chosen, and Escape closes the list alone", () => {
    make();
    const outside = vi.fn();
    document.body.addEventListener("keydown", outside);
    type("as");
    expect(press("Enter")).toBe(true);
    expect(outside).toHaveBeenCalledOnce();
    // The Enter that takes a row is the list's own: a dialog around it does not submit.
    press("ArrowDown");
    outside.mockClear();
    expect(press("Enter")).toBe(false);
    expect(outside).not.toHaveBeenCalled();
    expect(field().value).toBe("Asia/Seoul");
    type("as");
    expect(press("Escape")).toBe(false);
    expect(outside).not.toHaveBeenCalled();
    expect(list().hidden).toBe(true);
    expect(field().value).toBe("as");
    expect(press("Escape")).toBe(true);
    expect(outside).toHaveBeenCalledOnce();
    document.body.removeEventListener("keydown", outside);
  });

  it("takes its keys before the page's own for the same field, and leaves it the rest", () => {
    const heard: string[] = [];
    field().addEventListener("keydown", (event) => heard.push(event.key));
    const zoned = make();
    type("as");
    press("ArrowDown");
    press("Enter");
    expect(field().value).toBe("Asia/Seoul");
    expect(heard).toEqual([]);
    // No list is open and nothing is chosen, so Enter adds what the field has.
    press("Enter");
    expect(heard).toEqual(["Enter"]);
    // With nothing in the list, the arrows are the page's too.
    zoned.offer([]);
    press("ArrowDown");
    expect(heard).toEqual(["Enter", "ArrowDown"]);
  });

  it("leaves the keys to the input method while a syllable is being written", () => {
    make();
    field().click();
    expect(press("ArrowDown", { isComposing: true })).toBe(true);
    expect(press("Enter", { isComposing: true })).toBe(true);
    expect(active()).toBeNull();
  });

  it("takes a row that is pressed without losing the focus, and closes when the focus leaves", () => {
    make();
    field().click();
    const row = list().children[2] as HTMLElement;
    const down = new Event("mousedown", { bubbles: true, cancelable: true });
    expect(row.dispatchEvent(down)).toBe(false);
    row.click();
    expect(field().value).toBe("America/New_York");
    field().click();
    field().dispatchEvent(new FocusEvent("blur"));
    expect(list().hidden).toBe(true);
  });

  it("shows no empty list, or says that nothing fits in words that cannot be taken", () => {
    make();
    type("mars");
    expect(list().hidden).toBe(true);
    document.body.innerHTML = `<input aria-label="Branch" />`;
    make({ none: "No such branch" });
    type("mars");
    expect(rows()).toEqual(["No such branch"]);
    press("ArrowDown");
    expect(active()).toBeNull();
    (list().firstElementChild as HTMLElement).click();
    expect(field().value).toBe("mars");
  });

  it("goes away when the one row left is what is typed, and lies on nothing below", () => {
    make();
    type("Europe/Pari");
    expect(rows()).toEqual(["Europe/Paris"]);
    type("Europe/Paris");
    expect(list().hidden).toBe(true);
    expect(field().getAttribute("aria-expanded")).toBe("false");
    // A press asks for all there is, whatever the field holds.
    field().click();
    expect(rows()).toHaveLength(zones.length);
  });

  it("reads a datalist as it is when the list opens, and shows none of its own", () => {
    document.body.innerHTML = `<input aria-label="Role" list="roles" /><datalist id="roles"></datalist>`;
    combobox(field());
    expect(field().hasAttribute("list")).toBe(false);
    const roles = document.getElementById("roles") as HTMLElement;
    roles.innerHTML = `<option value="admin">Administrator</option><option value="guest"></option>`;
    field().click();
    expect(rows()).toEqual(["Administrator", "guest"]);
    press("ArrowDown");
    press("Enter");
    expect(field().value).toBe("admin");
  });

  it("takes other options while it is open, and none in a field that cannot be written in", () => {
    const combo = make();
    type("s");
    combo.offer([{ value: "Asia/Singapore", note: "UTC+8" }]);
    expect(rows()).toEqual(["Asia/SingaporeUTC+8"]);
    combo.close();
    field().readOnly = true;
    field().click();
    expect(list().hidden).toBe(true);
  });
});
