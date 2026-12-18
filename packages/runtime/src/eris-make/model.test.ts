// What Eris's app tools take (ADR 0806): her arguments checked with a reason, the id an app takes,
// and the manifest and page app.save gets, valid by the app spec.
import { describe, expect, it } from "vitest";
import app from "../../../../specs/app/v0/app.schema.json";
import { specSchemas } from "../propose/specs";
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
      surfaces: [{ id: "main", title: "할 일", window: { size: { width: 420, height: 520 } } }],
    });
    expect(files.map((f) => f.path)).toEqual(["index.html"]);
    const page = files[0]?.text ?? "";
    expect(page).toContain('<html lang="ko">');
    expect(page).toContain("/_desk/tokens.css");
    expect(page).toContain('import { defineUiApp } from "/_desk/app-sdk.js"');
    expect(page).toContain('"우유"');
    expect(page).toContain("완료한 것 지우기");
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
});
