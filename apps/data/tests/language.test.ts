// @vitest-environment jsdom
// The page in the desk's language, and a change of it while a file is open: every word follows, and
// what the person was doing stays. What an agent reads stays English.
import { expect, it, vi } from "vitest";
import type { Language } from "../../../packages/bridge/src/index";
import { disk, file, mountPage } from "./harness";
import { say } from "./words";

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const A = file("~/data/a.json");
const BAD = file("~/data/bad.json");
const TEXT = `{\n  "name": "desk",\n  "list": [1, 2],\n  "name": "again"\n}\n`;
const FILES = { [A.path]: TEXT, [BAD.path]: '{\n  "a": 1,\n  "b": [1, 2,,3]\n}\n' };

const open = async (language: Language) => {
  const mounted = await mountPage({ handlers: disk(FILES), language });
  const speak = async (next: Language) => {
    mounted.host.language(next);
    await mounted.settle();
  };
  return { ...mounted, speak };
};
const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((el) => el.textContent);

it("shows the page in the desk's language, with and without a file", async () => {
  const { host } = await open("de");
  expect($("#empty").textContent).toContain(say("empty.title", {}, "de"));
  expect($("#name").textContent).toBe("Keine Datei geöffnet");
  await host.command("desk.files.visit", A);
  expect(texts(".modes button")).toEqual(["Baum", "Roh", "Beide"]);
  expect($("#search").getAttribute("placeholder")).toBe("Schlüssel, Werte suchen");
  expect(texts("#tree .key")).toEqual(["Wurzel", "name", "list", "name"]);
  expect(texts("#tree .badge")).toEqual(["doppelter Schlüssel"]);
  expect(texts("#tree .value")).toEqual(["3 Schlüssel", '"desk"', "2 Elemente", '"again"']);
  expect($("#tier").getAttribute("label")).toBe("Verlustfrei bearbeiten");
  expect($("#problems").textContent).toContain('Zeile 4, Spalte 3: Doppelter Schlüssel "name".');
  expect($("#status").textContent).toBe("a.json als JSON geöffnet.");
});

it("words a parse error on the page; an agent reads it in English", async () => {
  const { host } = await open("ko");
  await host.command("desk.files.visit", BAD);
  expect($("#problems").textContent).toContain(
    `3행 14열: ${say("json.value", { found: '","' }, "ko")}`,
  );
  expect($("#status").textContent).toContain("구문 오류 1개, 첫 오류는 3행입니다.");
  const read = (await host.command("endue.data.read", {})) as { errors: unknown };
  expect(read.errors).toEqual([
    { message: expect.stringMatching(/^Unexpected ",": expected a value\.$/), line: 3, col: 14 },
  ]);
});

it("follows a change of language, and leaves the edit, the selection and the scroll", async () => {
  const { host, speak } = await open("de");
  await host.command("desk.files.visit", A);
  $("#search").focus();
  ($("#search") as HTMLInputElement).value = "desk";
  $("#search").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await vi.waitFor(() => expect($("#search-count").textContent).toBe('1 von 1 · name = "desk"'));
  $("#tree").dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
  await vi.waitFor(() => expect($("#tree input.edit")).not.toBeNull());
  const input = $<HTMLInputElement>("#tree input.edit");
  expect(input.getAttribute("aria-label")).toBe("Neuer Wert von name");
  input.value = "half typed";
  $("#raw").scrollTop = 7;
  $("#tree").scrollTop = 5;

  await speak("fr");
  expect($("#tree input.edit")).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("half typed");
  expect(input.getAttribute("aria-label")).toBe(say("edit.value", { label: "name" }, "fr"));
  expect($("#tree [aria-selected=true]").dataset.key).toBe("0/0");
  expect($("#pointer").textContent).toBe("/name");
  expect([$("#raw").scrollTop, $("#tree").scrollTop]).toEqual([7, 5]);
  expect($<HTMLInputElement>("#search").value).toBe("desk");
  expect($("#search-count").textContent).toBe('1 sur 1 · name = "desk"');
  expect(texts(".modes button")).toEqual(["Arbre", "Brut", "Les deux"]);
  expect(texts("#tree .key")).toEqual(["racine", "name", "list", "name"]);
  expect($("#tree").getAttribute("aria-label")).toBe("Arbre de a.json");
  expect($("#tier").getAttribute("label")).toBe("Édition sans perte");
  expect($("#problems").textContent).toContain('Clé "name" en double.');
  expect($("#status").textContent).toBe("a.json ouvert au format JSON.");

  // The edit goes on as if nothing had happened.
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await vi.waitFor(() => expect($("#status").textContent).toBe("a.json modifié."));
  expect(texts("#tree .value")).toContain('"half typed"');
});
