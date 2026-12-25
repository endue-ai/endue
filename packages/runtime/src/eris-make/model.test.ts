// What Eris's app tools take (ADR 0807): her arguments checked with a reason, the id an app takes,
// and the manifest and page app.save gets, valid by the app spec.
import { describe, expect, it } from "vitest";
import app from "../../../../specs/app/v0/app.schema.json";
import { specSchemas } from "../propose/specs";
import { CHECK_SCRIPT } from "./check-page";
import { appOf, freeOf, idFor, readMake, sketchIdFor, slug, tag } from "./model";
import { isDocument, pageOf } from "./page";

const MANIFEST = `${app.$id}#/$defs/AppManifest`;
const USUAL = { width: 480, height: 560, icon: "sparkle" };

describe("an app Eris makes", () => {
  it("needs a name and a page, a template, html or js, and says what to change", () => {
    expect(() => readMake(undefined)).toThrow(/name/);
    expect(() => readMake({ template: "checklist" })).toThrow(/name is missing/);
    expect(() => readMake({ name: "Todo" })).toThrow(/template .*, html or js/);
    expect(() => readMake({ name: "Todo", template: "kanban" })).toThrow(/checklist, notes/);
    expect(() => readMake({ name: "Todo", template: "notes", data: [1] })).toThrow(/data/);
    expect(() => readMake({ name: "Todo", html: "<p>", icon: "Big Star" })).toThrow(/icon/);
    expect(readMake({ name: " Todo ", template: "checklist", width: 99999 })).toMatchObject({
      name: "Todo",
      template: "checklist",
      width: 1600,
      data: {},
    });
    expect(readMake({ title: "Rain", html: "<svg/>" }, "title").name).toBe("Rain");
    // A script alone draws the whole body: a weak brain often sends only that.
    expect(readMake({ title: "Rain", js: "document.body.append('x')" }, "title")).toMatchObject({
      js: "document.body.append('x')",
    });
  });

  it("takes an id from her English words, else from the name, else a tag of the name", () => {
    expect(idFor({ name: "할 일 관리", id: "Todo List" })).toBe("local.todo-list");
    expect(idFor({ name: "Weekly Commits" })).toBe("local.weekly-commits");
    expect(idFor({ name: "할 일 관리" })).toBe(`local.app-${tag("할 일 관리")}`);
    expect(idFor({ name: "할 일", template: "checklist" })).toBe(`local.checklist-${tag("할 일")}`);
    expect(idFor({ name: "2026 plan" })).toBe("local.app-2026-plan");
    expect(sketchIdFor({ name: "Rain" }, 7)).toBe(`local.sketch-rain-${tag("7")}`);
    expect(sketchIdFor({ name: "이번 주 커밋" }, 7)).toBe(`local.sketch-${tag("7")}`);
    expect(slug("Café Notes!")).toBe("cafe-notes");
    expect(tag("할 일")).toBe(tag("할 일"));
    expect(freeOf("local.todo", new Set(["local.todo", "local.todo-2"]))).toBe("local.todo-3");
  });

  it("makes a UI app inside local. whose manifest the app spec accepts, with one page", () => {
    const made = readMake({
      name: "할 일",
      id: "todo",
      template: "checklist",
      data: { items: ["우유"] },
    });
    const { manifest, files } = appOf(made, "local.todo", "ko", USUAL);
    expect(specSchemas().validate(manifest, MANIFEST)).toEqual([]);
    expect(manifest).toMatchObject({
      id: "local.todo",
      name: "할 일",
      kind: "ui",
      entry: "index.html",
      icon: "tasks",
      surfaces: [{ id: "main", title: "할 일", window: { size: { width: 470, height: 440 } } }],
    });
    expect(files.map((f) => f.path)).toEqual(["index.html"]);
    const page = files[0]?.text ?? "";
    expect(page).toContain('<html lang="ko">');
    expect(page).toContain("/_desk/tokens.css");
    expect(page).toContain('import { defineUiApp } from "/_desk/app-sdk.js"');
    expect(page).toContain('"우유"');
    expect(page).toContain("완료한 것 지우기");
  });

  it("declares the commands she gives as its own, valid by the app spec, or none (#1999)", () => {
    const args = { type: "object", properties: { text: { type: "string" } } };
    const made = readMake({
      name: "Todo",
      html: "<ul></ul>",
      commands: [{ name: "add-task", title: "Add a task", description: "Adds one.", args }],
    });
    const { manifest } = appOf(made, "local.todo", "en", USUAL);
    expect(specSchemas().validate(manifest, MANIFEST)).toEqual([]);
    expect(manifest.contributes).toEqual({
      commands: [
        {
          id: "local.todo.add-task",
          title: "Add a task",
          agent: true,
          description: "Adds one.",
          args,
        },
      ],
    });
    expect(() => readMake({ name: "Todo", html: "<p>", commands: [{ name: "Add" }] })).toThrow(
      /Command 1: name is lowercase/,
    );
    // None given: none, or those of the app it changes.
    const plain = readMake({ name: "Todo", html: "<p>" });
    expect(appOf(plain, "local.todo", "en", USUAL).manifest).not.toHaveProperty("contributes");
    const kept = manifest.contributes?.commands ?? [];
    expect(appOf(plain, "local.todo", "en", USUAL, kept).manifest.contributes).toEqual({
      commands: kept,
    });
    const cleared = readMake({ name: "Todo", html: "<p>", commands: [] });
    expect(appOf(cleared, "local.todo", "en", USUAL, kept).manifest).not.toHaveProperty(
      "contributes",
    );
  });

  it("a page she writes keeps her html, css and script, and a whole document its own head", () => {
    const body = pageOf({
      title: "A <b>",
      lang: "en",
      html: "<p>hi</p>",
      css: "p{}",
      js: "x()</script>",
    });
    expect(body).toContain("<title>A &lt;b&gt;</title>");
    expect(body).toContain("<p>hi</p>");
    expect(body).toContain("<style>\np{}\n</style>");
    expect(body).toContain("x()<\\/script>");
    expect(body.indexOf("window.desk = ")).toBeLessThan(body.indexOf("<p>hi</p>"));

    const whole =
      "<!DOCTYPE html><html><head><title>Mine</title></head><body><p>x</p></body></html>";
    expect(isDocument(whole)).toBe(true);
    const doc = pageOf({ title: "T", lang: "en", html: whole, js: "go()" });
    expect(doc).toContain("<title>Mine</title>");
    expect(doc.indexOf("window.desk = ")).toBeGreaterThan(doc.indexOf("<head>"));
    expect(doc.indexOf("go()")).toBeLessThan(doc.indexOf("</body>"));
    expect(isDocument("<p>x</p>")).toBe(false);
  });

  it("every page runs the check first, before the desk object and her code (#1937)", () => {
    const parts = { title: "T", lang: "en", css: "p{}", js: "go()" };
    const whole = "<!doctype html><html><head><script>mine()</script></head><body></body></html>";
    for (const html of ["<p>hi</p>", whole]) {
      const page = pageOf({ ...parts, html });
      const check = page.indexOf(CHECK_SCRIPT);
      expect(check, html).toBeGreaterThan(-1);
      expect(page.indexOf(CHECK_SCRIPT, check + 1), html).toBe(-1);
      expect(check).toBeLessThan(page.indexOf("window.desk = "));
      expect(check).toBeLessThan(page.indexOf("/_desk/tokens.css"));
      expect(check).toBeLessThan(page.indexOf("go()"));
      if (html === whole) expect(check).toBeLessThan(page.indexOf("mine()"));
      expect(page.indexOf('<meta charset="utf-8" />')).toBeLessThan(check);
    }
  });
});

describe("the size of a page (ADR 0952)", () => {
  it("holds a real larger app, Calendar's 241 KB script, for her own pages and builds alike", () => {
    const js = "x".repeat(241_385);
    const made = readMake({ name: "Calendar", html: "<main></main>", css: "c".repeat(10_425), js });
    expect(made.js).toHaveLength(241_385);
    expect(() => readMake({ name: "Big", js: "x".repeat(600_001) })).toThrow(
      /js is longer than 600000 characters/,
    );
    expect(() => readMake({ name: "Big", html: "x".repeat(400_001) })).toThrow(/html is longer/);
  });
});
