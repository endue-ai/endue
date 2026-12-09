// @vitest-environment jsdom
// The terminal speaks the desk's language and follows a change of it while open: what it says on its
// status line and in an exit banner, the search bar, the tabs' labels and a question over a pane, with
// what was typed, chosen and answered kept.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNotes } from "../ui/notes.js";
import { createSearchBar } from "../ui/searchbar.js";
import { createTabs } from "../ui/tabs.js";
import { label } from "../ui/words.js";
import { denied, mount } from "./harness";
import { say, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const page = () => {
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
  return document;
};

describe("the terminal's language", () => {
  it("words a failure and an exit banner in the desk's language, and again when it changes", async () => {
    const m = await mount({
      language: "ko",
      handlers: { "proc.spawn": () => Promise.reject(denied("proc:spawn")) },
    });
    const ko = sayIn("ko");
    expect(m.view.statuses.at(-1)).toBe(ko("launch.denied", { command: "zsh" }));
    // What an agent reads stays English.
    expect(m.app.sessions()[0]).toMatchObject({ exit: "Not allowed to run zsh." });
    expect(m.view.ended.at(-1)).toEqual({
      id: "t-1",
      text: ko("launch.denied", { command: "zsh" }),
    });

    m.host.language("de");
    await m.settle();
    expect(m.view.ended.at(-1)).toEqual({
      id: "t-1",
      text: sayIn("de")("launch.denied", { command: "zsh" }),
    });
    expect(m.app.sessions()[0]).toMatchObject({ exit: "Not allowed to run zsh." });
  });

  it("says how a program ended in the person's language", async () => {
    const m = await mount({ language: "fr" });
    m.host.emit({ event: "proc.exit", data: { procId: "p1", code: 2 } });
    await m.settle();
    expect(m.view.ended.at(-1)?.text).toBe(sayIn("fr")("exit.code", { title: "zsh", code: 2 }));
    m.host.language("ja");
    await m.settle();
    expect(m.view.ended.at(-1)?.text).toBe(sayIn("ja")("exit.code", { title: "zsh", code: 2 }));
  });

  it("labels the page's own elements from the catalog", () => {
    const doc = page();
    label(doc, sayIn("de"));
    expect(doc.getElementById("tabs")?.getAttribute("aria-label")).toBe(sayIn("de")("tabs.label"));
    expect(doc.title).toBe(sayIn("de")("title"));
  });
});

describe("the bar, the tabs and a question", () => {
  it("word their labels again and keep what was typed, pressed and answered", async () => {
    const doc = page();
    let words = sayIn("en");
    const t = (id: string, params?: Record<string, string | number>) => words(id, params);

    const bar = createSearchBar(doc, doc.getElementById("search") as HTMLElement, {
      search: () => undefined,
      back: () => {},
      t,
    });
    bar.show();
    const query = doc.querySelector<HTMLInputElement>(".search-query") as HTMLInputElement;
    query.value = "error";
    const flag = doc.querySelector<HTMLButtonElement>('[data-name="search.case"]');
    flag?.click();
    expect(flag?.title).toBe(say("search.case"));

    const tabs = createTabs(
      doc,
      doc.getElementById("tabs") as HTMLElement,
      { select() {}, activate() {}, close() {}, rename() {}, move() {} },
      undefined,
      t,
    );
    const tab = tabs.add("t-1", "zsh", "panel-t-1");
    tabs.badge("t-1", 3);
    tabs.rename("t-1");
    const rename = doc.querySelector<HTMLInputElement>(".tab-rename") as HTMLInputElement;
    rename.value = "build";

    const notes = createNotes(doc, t);
    const item = { pane: doc.createElement("div"), note: null, term: { focus() {} } };
    const answer = notes.ask(item, 3);

    words = sayIn("ko");
    bar.speak();
    tabs.speak();
    notes.speak();
    expect(query.placeholder).toBe(words("search.find"));
    expect(query.value).toBe("error");
    expect(flag?.title).toBe(words("search.case"));
    expect(flag?.getAttribute("aria-label")).toBe(words("search.case"));
    expect(flag?.getAttribute("aria-pressed")).toBe("true");
    expect(tab.label.getAttribute("aria-label")).toBe(
      words("tab.unread", { title: "zsh", count: 3 }),
    );
    expect(tab.close.getAttribute("aria-label")).toBe(words("tab.close", { title: "zsh" }));
    expect(rename.getAttribute("aria-label")).toBe(words("tab.name"));
    expect(rename.value).toBe("build");
    expect(item.pane.querySelector(".pane-note span")?.textContent).toBe(
      words("paste.ask", { count: 3 }),
    );
    const buttons = [...item.pane.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual([
      words("paste.confirm"),
      words("paste.cancel"),
    ]);
    buttons[0]?.click();
    await expect(answer).resolves.toBe(true);
  });
});
