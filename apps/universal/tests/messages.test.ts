// @vitest-environment jsdom
// The words: the catalogs hold every id the code reads, and the builder and the bar show the desk's
// language and follow a change of it without losing what the person typed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { createBuilder } from "../ui/builder.js";
import { createScreen } from "../ui/screen.js";
import { catalog, messages } from "./harness";

const app = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(app, path), "utf8");
const en = catalog("en");

it("the catalogs hold every id the page, the modules and the manifest read", () => {
  const text = readdirSync(join(app, "ui"))
    .filter((name) => name.endsWith(".js"))
    .map((name) => read(`ui/${name}`))
    .concat(read("app.json"))
    .join("\n");
  const ids = new Set<string>();
  for (const m of text.matchAll(/\b(?:t|say)\(\s*(?:\(\) => )?"([\w.]+)"/g)) ids.add(m[1] ?? "");
  for (const m of text.matchAll(/\bt\("([\w.]+)"/g)) ids.add(m[1] ?? "");
  for (const m of text.matchAll(/(?:data-(?:t|label|example)": |noticeId = [^"]*)"([\w.]+)"/g))
    ids.add(m[1] ?? "");
  for (const m of text.matchAll(
    /(?:"titleMessage": |problem: |t\(missing|failed: |missing: )"([\w.]+)"/g,
  ))
    ids.add(m[1] ?? "");
  for (const m of text.matchAll(/"((?:failure|problem|screen|bar|notice|builder)\.[\w.]+)"/g))
    ids.add(m[1] ?? "");
  for (const m of text.matchAll(/`((?:source|shape|role|kind)\.)\$\{/g))
    for (const id of Object.keys(en)) if (id.startsWith(m[1] ?? "")) ids.add(id);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  for (const language of ["ko", "ja", "zh", "fr", "de"])
    expect(Object.keys(catalog(language)), language).toEqual(Object.keys(en));
});

async function mount() {
  const host = createTestHost({
    appId: "desk.universal",
    language: "de",
    messages: messages(),
    files: {},
    grants: [{ permission: "fs:read", paths: ["~/**"] }],
  });
  const ctx = await defineUiApp({ mount() {} }, host.transport);
  await ctx.messages.ready;
  const page = document.createElement("main");
  document.body.append(page);
  const builder = createBuilder(page, ctx, { saved() {}, cancelled() {} });
  const screen = createScreen(page, ctx);
  ctx.messages.onChange(() => {
    builder.label();
    screen.label();
  });
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await host.settle();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { host, page, builder, screen, settle };
}

it("shows the desk's language and follows a change, keeping what was typed and the failure shown", async () => {
  document.body.replaceChildren();
  const m = await mount();
  const de = catalog("de");
  const $ = <T extends Element = HTMLElement>(selector: string) => {
    const found = m.page.querySelector<T>(selector);
    if (!found) throw new Error(`no ${selector}`);
    return found;
  };
  await m.builder.start(undefined, { view: { by: "desk" } });
  expect($(".build-step legend").textContent).toBe(de["builder.source"]);
  expect($('[data-shape="kanban"]').textContent).toBe(de["shape.kanban"]);
  expect($(".build-actions .desk-btn-primary").textContent).toBe(de["builder.save"]);
  expect($(".build-status").textContent).toBe(de["builder.pick"]);
  expect(m.screen.bar.element.getAttribute("aria-label")).toBe(de["bar.label"]);

  const where = $<HTMLInputElement>(`input[aria-label="${de["builder.where"]}"]`);
  where.value = "~/boards/gone.yaml";
  await m.builder.load();
  expect($(".build-status").textContent).toBe(
    de["failure.noFile"]?.toString().replace("{where}", "~/boards/gone.yaml"),
  );

  m.host.language("ko");
  await m.settle();
  const ko = catalog("ko");
  expect($(".build-step legend").textContent).toBe(ko["builder.source"]);
  expect($('[data-shape="kanban"]').textContent).toBe(ko["shape.kanban"]);
  expect($(".build-actions .desk-btn-primary").textContent).toBe(ko["builder.save"]);
  expect(m.screen.bar.element.getAttribute("aria-label")).toBe(ko["bar.label"]);
  expect($(".build-status").textContent).toBe(
    String(ko["failure.noFile"]).replace("{where}", "~/boards/gone.yaml"),
  );
  expect($<HTMLInputElement>(`input[aria-label="${ko["builder.where"]}"]`).value).toBe(
    "~/boards/gone.yaml",
  );
});
