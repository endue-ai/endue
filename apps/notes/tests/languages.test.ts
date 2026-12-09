// @vitest-environment jsdom
// The page speaks the desk's language and follows a change of it, with the note's text, the filter
// and the list as they were.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { countText } from "../ui/count.js";
import { createShelfView } from "../ui/shelf-view.js";
import { createView } from "../ui/view.js";
import { catalogs, words } from "./harness";

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const english = (id: string) => (catalogs.en?.[id] as string) ?? id;

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(import.meta.dirname, "../ui/index.html"),
    "utf8",
  );
});

it("shows its words in the desk's language and draws them again when it changes", async () => {
  const messages = words("de");
  const none = { edit() {} };
  const counter = { count: async (text: string) => countText(text), cancel() {} };
  const view = createView(document, none, counter, messages);
  const nothing = () => {};
  const actions = {
    open: nothing,
    create: nothing,
    rename: nothing,
    remove: nothing,
    filter: nothing,
  };
  const editor = byId("note-text");
  const shelf = createShelfView(document, actions, { text: () => "", editor }, messages);

  expect(byId("shelf-new").textContent).toBe(messages.t("shelf.new"));
  expect(byId("shelf-new").textContent).not.toBe(english("shelf.new"));
  expect(byId("note-name").textContent).toBe(messages.t("note.none"));
  expect(document.title).toBe(messages.t("title"));

  view.note({
    buffer: "a",
    path: "~/Notes/a.md",
    name: "a.md",
    text: "hello world",
    modified: true,
  });
  shelf.list([{ path: "~/Notes/a.md", name: "a.md", title: "" }], "~/Notes/a.md", "");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const German = messages.t("count.summary", { words: 2, characters: 11 });
  expect(byId("note-count").textContent).toBe(German);
  (byId("shelf-filter") as HTMLInputElement).value = "meet";
  (byId("note-text") as HTMLTextAreaElement).value = "hello world";

  messages.set("ko");
  expect(byId("shelf-new").textContent).toBe(messages.t("shelf.new"));
  expect(byId("note-count").textContent).toBe(
    messages.t("count.summary", { words: 2, characters: 11 }),
  );
  expect(byId("note-count").textContent).not.toBe(German);
  expect(document.querySelector(".desk-list-desc")?.textContent).toBe(messages.t("shelf.untitled"));
  expect(byId("note-name").textContent).toBe("a.md");
  expect((byId("shelf-filter") as HTMLInputElement).value).toBe("meet");
  expect((byId("note-text") as HTMLTextAreaElement).value).toBe("hello world");
});
