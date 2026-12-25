// The Notes page on jsdom, for tests that need its elements and the editor component itself. jsdom lays
// nothing out, so the component, which asks where its text lies, is told that it lies nowhere.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Language } from "../../../packages/bridge/src/index";
import { mountEditor } from "../ui/editor-view.js";
import { fill } from "../ui/words.js";
import { words } from "./harness";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8").replace(
  /<script[\s\S]*?<\/script>/g,
  "",
);

export const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/** Put the page in the document, with nothing in it but its markup. */
export function openPage() {
  const nowhere = () => DOMRect.fromRect({});
  Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: nowhere });
  document.documentElement.innerHTML = html;
}

/** The page with the editor component over `text`, the caret at `caret` (its start). */
export function openEditor(text: string, { markdown = false, caret = 0, language = "en" } = {}) {
  openPage();
  const messages = words(language as Language);
  fill(document, messages.t);
  messages.onChange(() => fill(document, messages.t));
  const field = byId<HTMLTextAreaElement>("note-text");
  field.hidden = false;
  field.value = text;
  field.setSelectionRange(caret, caret);
  const edits: string[] = [];
  const view = mountEditor(
    field,
    (value) => edits.push(value),
    field.setSelectionRange.bind(field),
    messages,
  );
  view.open(markdown);
  const content = view.element.querySelector<HTMLElement>(".cm-content") as HTMLElement;
  /** Press a key where the focus would be. Answers whether the page left it to the desk. */
  const press = (key: string, more: KeyboardEventInit = {}, on: HTMLElement = content) => {
    const keyCode = /^[a-z]$/iu.test(key) ? key.toUpperCase().charCodeAt(0) : 0;
    const init = { key, keyCode, bubbles: true, cancelable: true, ...more };
    return on.dispatchEvent(new KeyboardEvent("keydown", init));
  };
  return { view, field, edits, messages, content, press };
}
