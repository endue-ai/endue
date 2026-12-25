// @vitest-environment jsdom
// A change of the desk's language while the app is open (ADR 0458): the page, its workers and what is
// open on it speak the new one, and the editor's text, a result and a half-filled form stay.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { again, loadLanguage, t, useLanguage } from "../ui/strings/index.js";
import { followLanguage, sayAgain } from "../ui/strings/markup.js";
import { speaking } from "../ui/strings/workers.js";
import { createView } from "../ui/view.js";
import { createPanelBox } from "../ui/view-panel.js";
import { fakeFeature } from "./fake-feature";
import { SAVED } from "./harness";

const html = readFileSync("apps/database/ui/index.html", "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const field = (id: string) => byId(id) as HTMLInputElement;
const speak = (language: string) =>
  loadLanguage(language, async (url) => JSON.parse(readFileSync(url, "utf8")));

beforeEach(() => {
  // jsdom lays nothing out; the console's editor asks a range for its boxes.
  Range.prototype.getClientRects = (() => []) as never;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

afterEach(() => useLanguage("en", undefined));

it("the open page says its words again and keeps the editor's text, the result and the form", async () => {
  const conn = SAVED[1] ?? null;
  const view = createView(document, () => undefined);
  const set = { columns: ["Run", "id"], rows: [["Cancel", "1"]], truncated: false };
  const model = {
    id: "b-1",
    kind: "console",
    connection: conn?.id,
    name: "Console",
    text: "select 'Cancel' as \"Run\", 1 as id",
    table: null,
    execution: null,
    running: false,
    tab: 0,
    maxRows: 500,
    edit: null,
    page: null,
    shown: {
      summary: t("tabs.doneRan", { ran: 1, count: 1, time: "3 ms" }),
      tabs: [{ label: t("tabs.result"), kind: "rows", statement: 0, set, only: true }],
    },
  };
  const stop = followLanguage(document, () => view.console(model as never, conn));
  view.console(model as never, conn);
  byId("result").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  view.form({ mode: "new", fields: { ...conn, name: "" }, error: "", note: "" } as never);
  field("f-name").value = "Half a name";
  expect(byId("form").textContent).toContain(t("index.name"));
  const cells = () =>
    [...byId("result").querySelectorAll(".body [role=gridcell]")].map((c) => c.textContent);
  const before = cells();

  await speak("ko");
  expect(byId("summary").textContent).toBe(t("tabs.doneRan", { ran: 1, count: 1, time: "3 ms" }));
  expect(byId("summary").textContent).toMatch(/[가-힣]/u);
  expect(byId("tabs").textContent).toBe("결과");
  expect(byId("hints").textContent).toMatch(/[가-힣]/u);
  expect(byId("form").closest("dialog")?.open).toBe(true);
  expect(byId("form").textContent).toContain("이름");
  expect(field("f-name").value).toBe("Half a name");
  expect(field("editor").value).toBe(model.text);
  expect(cells()).toEqual(before);
  expect(before).toContain("Cancel");
  stop();
});

it("words again what `t` gave out, joined texts too, and nothing that is data", async () => {
  const cancel = t("index.close");
  document.body.innerHTML = `<button title="${cancel}">${cancel}</button><i>${cancel} · Ada</i>
    <table><tr><td>${cancel}</td></tr></table><pre>${cancel}</pre><b translate="no">${cancel}</b>`;
  await speak("de");
  sayAgain(document);
  expect(
    document.body.innerHTML,
  ).toBe(`<button title="Schließen">Schließen</button><i>Schließen · Ada</i>
    <table><tbody><tr><td>Close</td></tr></tbody></table><pre>Close</pre><b translate="no">Close</b>`);
  expect(again("Ada · Bob")).toBeUndefined();
  // A key's name is not the CSV field of the same word.
  const words = t("index.escape");
  const key = t("grid.finder.closeKey", { key: words });
  await speak("fr");
  expect(again(words)).not.toBe(words);
  expect(again(key)).toBe(`Fermer (${words})`);
});

it("an empty editor's placeholder follows", async () => {
  createView(document, () => undefined);
  const said = () => document.querySelector("#editor-box .cm-placeholder")?.textContent;
  expect(said()).toBe(t("index.selectModEnterRunsTheStatement"));
  followLanguage(document, () => undefined);
  await speak("de");
  expect(said()).toBe(t("index.selectModEnterRunsTheStatement"));
  expect(said()).toContain("führt");
});

it("a panel on screen is drawn again from its state", async () => {
  const log: string[] = [];
  const panels = fakeFeature(log).panels ?? {};
  const box = createPanelBox(document, byId("panel-box"), panels as never, () => undefined);
  const model = { id: "p-1", kind: "fake", connection: "c", name: "count", fake: { n: 3 } };
  box.draw(model as never);
  box.draw(model as never);
  expect(log).toEqual(["render p-1 3"]);
  await speak("ja");
  box.draw(model as never);
  box.draw(model as never);
  expect(log).toEqual(["render p-1 3", "update p-1 3"]);
});

it("a worker is handed the language at its start and at each change; English needs none", async () => {
  const worker = { postMessage: vi.fn() };
  const start = speaking(() => worker as unknown as Worker);
  start(new URL("file:///w.js"));
  expect(worker.postMessage).not.toHaveBeenCalled();
  await speak("fr");
  const words = worker.postMessage.mock.lastCall?.[0].words;
  expect(words.language).toBe("fr");
  expect(words.catalog["index.close"]).toBe("Fermer");
  start(new URL("file:///w.js"));
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
});
