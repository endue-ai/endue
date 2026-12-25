// @vitest-environment jsdom
// The note's text before, while and after the editor component loads: one text, one selection, and the
// native field as the editor where the component cannot be.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNoteEditor } from "../ui/editor.js";
import { words } from "./harness";

const large = "endue text\n".repeat(110_000);
type Module = Pick<typeof import("../ui/editor-view.js"), "mountEditor">;

beforeEach(() => {
  document.body.replaceChildren();
});

function setup() {
  const field = document.createElement("textarea");
  document.body.append(field);
  const component = {
    element: document.createElement("div"),
    focus: vi.fn(),
    destroy: vi.fn(),
    open: vi.fn(),
    update: vi.fn(),
    select: vi.fn(),
    insert: vi.fn(),
    find: vi.fn(),
    finds: vi.fn(() => true),
    where: vi.fn(() => ({ scroll: 7, top: [3, 4] as [number, number] })),
    place: vi.fn(),
  };
  const mountEditor = vi.fn(() => component);
  let complete!: (module: Module) => void;
  let reject!: (reason: Error) => void;
  const module = new Promise<Module>((resolve, fail) => {
    complete = resolve;
    reject = fail;
  });
  const edit = vi.fn();
  const request = vi.fn(() => module);
  const editor = createNoteEditor(field, edit, words(), request);
  return {
    editor,
    field,
    component,
    edit,
    mountEditor,
    request,
    load: () => {
      complete({ mountEditor });
      return editor.ready;
    },
    reject,
  };
}

describe("before the component is there", () => {
  it("is asked for at once, and once", async () => {
    const { editor, request, load, mountEditor, component, field } = setup();
    expect(request).toHaveBeenCalledOnce();
    expect(await load()).toBe(true);
    editor.show("a", "one", true);
    editor.show("b", large);
    expect(request).toHaveBeenCalledOnce();
    expect(mountEditor).toHaveBeenCalledOnce();
    expect(component.open.mock.calls).toEqual([[false], [true], [false]]);
    expect(editor.element).toBe(component.element);
    expect(field.dataset.viewport).toBe("ready");
  });

  it("the native field takes the text, the focus and the selection, and hands them over", async () => {
    const { editor, field, component, edit, load } = setup();
    editor.show("a", "one two", true);
    field.focus();
    field.setSelectionRange(4, 7);
    editor.insert("note");
    expect(edit).toHaveBeenLastCalledWith("one note");
    expect(editor.finds(new KeyboardEvent("keydown"))).toBe(false);
    editor.find();
    await load();
    expect(field.value).toBe("one note");
    expect(field.selectionStart).toBe(8);
    expect(component.open).toHaveBeenCalledExactlyOnceWith(true);
    expect(component.focus).toHaveBeenCalledOnce();
    // Nobody had put it anywhere: it shows its caret.
    expect(component.place).not.toHaveBeenCalled();
  });

  it("a place put back waits for the component", async () => {
    const { editor, component, load, field } = setup();
    editor.show("a", "one two");
    editor.place({ start: 1, end: 3, scroll: 120, top: [5, 6] });
    expect([field.selectionStart, field.selectionEnd]).toEqual([1, 3]);
    await load();
    expect(component.place).toHaveBeenCalledExactlyOnceWith({ scroll: 120, top: [5, 6] });
    expect(component.focus).not.toHaveBeenCalled();
  });

  it("the place of one note is not another's", async () => {
    const { editor, component, load } = setup();
    editor.show("a", "one two");
    editor.place({ start: 1, end: 3, scroll: 120 });
    editor.show("b", "three");
    await load();
    expect(component.place).not.toHaveBeenCalled();
  });

  it.each(["load", "start"])("stays the editor when the component does not %s", async (what) => {
    const { editor, field, edit, reject, mountEditor, load } = setup();
    editor.show("a", large);
    field.focus();
    if (what === "load") reject(new Error("Asset unavailable"));
    else {
      mountEditor.mockImplementation(() => {
        throw new Error("no");
      });
      void load();
    }
    expect(await editor.ready).toBe(false);
    expect(editor.element).toBe(field);
    expect(field.dataset.viewport).toBeUndefined();
    expect(document.activeElement).toBe(field);
    field.setSelectionRange(0, 0);
    editor.insert("endue ");
    expect(edit).toHaveBeenLastCalledWith(`endue ${large}`);
    expect(editor.finds(new KeyboardEvent("keydown"))).toBe(false);
  });
});

describe("the text of a note", () => {
  it("opens with the caret at its end, a very long one at its start, whatever was there before", () => {
    const { editor, field } = setup();
    const at = () => [field.selectionStart, field.selectionEnd];
    editor.show("a", "one");
    expect(at()).toEqual([3, 3]);
    editor.show("b", large);
    expect(at()).toEqual([0, 0]);
    // The same words in another note: it opens as any other does.
    editor.show("c", "same");
    field.setSelectionRange(1, 1);
    editor.show("d", "same");
    expect(at()).toEqual([4, 4]);
  });

  it("is told apart from its next text: shown again it stays, changed it keeps its place", async () => {
    const { editor, component, load, field } = setup();
    await load();
    expect(editor.show("a", "one", true)).toBe(true);
    component.open.mockClear();
    expect(editor.show("a", "one", true)).toBe(false);
    expect(component.open).not.toHaveBeenCalled();
    expect(component.update).not.toHaveBeenCalled();
    field.setSelectionRange(1, 1);
    expect(editor.show("a", "one two", true)).toBe(true);
    expect(component.update).toHaveBeenCalledExactlyOnceWith("one two");
    expect(component.open).not.toHaveBeenCalled();
    // Renamed to a file that is no Markdown, it looks like one, with its caret where it was.
    field.setSelectionRange(1, 1);
    expect(editor.show("a", "one two", false)).toBe(false);
    expect(component.open).toHaveBeenCalledExactlyOnceWith(false);
    expect(field.selectionStart).toBe(1);
  });

  it("has one kind of line end, so a file with another is not a change each time it is shown", () => {
    const { editor, field } = setup();
    expect(editor.show("a", "one\r\ntwo\rthree\n")).toBe(true);
    expect(field.value).toBe("one\ntwo\nthree\n");
    field.setSelectionRange(1, 1);
    expect(editor.show("a", "one\r\ntwo\rthree\n")).toBe(false);
    expect(field.selectionStart).toBe(1);
  });

  it("goes when no note is open", () => {
    const { editor, field } = setup();
    editor.show("a", "one");
    editor.show(undefined, "");
    expect(field.value).toBe("");
  });
});

it("asks the component where the person is, and has it find", async () => {
  const { editor, component, load, field } = setup();
  editor.show("a", "one two");
  field.setSelectionRange(1, 2);
  expect(editor.where()).toEqual({ start: 1, end: 2, scroll: 0 });
  await load();
  expect(editor.where()).toEqual({ start: 1, end: 2, scroll: 7, top: [3, 4] });
  editor.place({ start: 2, end: 2, scroll: 5 });
  expect(component.select).toHaveBeenCalled();
  expect(component.place).toHaveBeenLastCalledWith({ scroll: 5 });
  editor.find();
  expect(component.find).toHaveBeenCalledOnce();
  expect(editor.finds(new KeyboardEvent("keydown"))).toBe(true);
});
