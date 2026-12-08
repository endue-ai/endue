// @vitest-environment jsdom
// What the console editor keeps for a console (ui/view-editor.js) goes when the console closes, on
// screen or not.
import { beforeAll, expect, it } from "vitest";
import { EditorView, undo } from "../ui/vendor/editor/editor-component.mjs";
import { createEditor } from "../ui/view-editor.js";

beforeAll(() => {
  // jsdom lays nothing out; the component measures ranges of text.
  const none = () => Object.assign([], { item: () => null });
  Range.prototype.getClientRects = none as never;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

function setup() {
  document.body.innerHTML =
    '<div id="box"><pre id="layer"></pre><textarea id="editor"></textarea><ul id="list"></ul></div>';
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  const box = byId("box");
  const editor = byId("editor") as HTMLTextAreaElement;
  const parts = { box, editor, layer: byId("layer"), list: byId("list") };
  const ed = createEditor(
    document,
    parts,
    () => undefined,
    () => false,
  );
  ed.show("select 1", "postgresql", false, "first");
  const view = EditorView.findFromDOM(box.querySelector(".cm-editor") as HTMLElement);
  if (!view) throw new Error("no editor component");
  view.dispatch({ changes: { from: 8, insert: ";" }, userEvent: "input.type" });
  return { ed, view };
}

it.each([true, false])("a console that closed (on screen: %s) keeps no history", (onScreen) => {
  const { ed, view } = setup();
  if (onScreen) ed.closed("first");
  ed.show("select 2", "postgresql", false, "second");
  if (!onScreen) ed.closed("first");
  ed.show("select 1;", "postgresql", false, "first");
  expect(undo(view)).toBe(false);
  expect(view.state.doc.toString()).toBe("select 1;");
});
