// @vitest-environment jsdom
// The window in the desk's other languages: it shows the words of that language's catalog, and a
// change of language while it is open draws them again without losing what was typed or selected.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeLlm } from "../dev/fake-llm.mjs";
import { createApp } from "../ui/app.js";
import { followLanguage } from "../ui/say.js";
import { mountShell } from "../ui/view-shell.js";
import { useLanguage, words } from "./english";
import { type NodeBridge, nodeBridge } from "./node-bridge.js";

const catalog = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8"));

let fake: Awaited<ReturnType<typeof startFakeLlm>>;
let bridge: NodeBridge;

beforeAll(async () => {
  fake = await startFakeLlm({ tokenMs: 1 });
  bridge = nodeBridge({ remap: new Map([[11434, fake.ollamaPort]]) });
  globalThis.requestAnimationFrame ??= ((fn: FrameRequestCallback) =>
    setTimeout(() => fn(0), 0)) as unknown as typeof requestAnimationFrame;
  Element.prototype.scrollIntoView ??= () => {};
});
afterAll(async () => {
  await useLanguage("en");
  bridge.close();
  await fake.close();
});

const $ = (selector: string) => document.querySelector(selector) as HTMLElement;
const $$ = (selector: string) => [...document.querySelectorAll(selector)] as HTMLElement[];

describe("the window in another language", () => {
  it("shows Korean, then German at once, keeping what was typed", { timeout: 30000 }, async () => {
    const [ko, de] = [catalog("ko"), catalog("de")];
    await useLanguage("ko");
    const app = createApp(bridge, { storeDelayMs: 5, autoTitle: false });
    followLanguage(app.S);
    mountShell(app, document.body);
    await app.start();

    expect($(".lm-empty-title").textContent).toBe(ko["chat.empty.title"]);
    expect($(".lm-search").getAttribute("placeholder")).toBe(ko["threads.search"]);
    expect($$(".lm-rail-label").map((el) => el.textContent)).toEqual([
      ko["section.chat.short"],
      ko["section.models.short"],
      ko["section.discover.short"],
      ko["section.inside.short"],
    ]);
    const field = $(".lm-input") as HTMLTextAreaElement;
    expect(field.placeholder).toBe(ko["composer.placeholder"]);
    field.value = "안녕하세요, 여기에 쓰는 중";
    field.setSelectionRange(2, 5);

    await useLanguage("de");
    expect($(".lm-empty-title").textContent).toBe(de["chat.empty.title"]);
    expect($(".lm-search").getAttribute("placeholder")).toBe(de["threads.search"]);
    expect($(".lm-rail").getAttribute("aria-label")).toBe(de["shell.sections"]);
    expect($(".lm-rail-btn[aria-current]").getAttribute("aria-label")).toBe(de["section.chat"]);
    expect(($(".lm-input") as HTMLTextAreaElement).placeholder).toBe(de["composer.placeholder"]);
    // The same field, with its text and selection.
    expect($(".lm-input")).toBe(field);
    expect(field.value).toBe("안녕하세요, 여기에 쓰는 중");
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 5]);

    $$(".lm-rail-btn")[1]?.click();
    expect($(".lm-page-title").textContent).toBe(de["models.title"]);
    await useLanguage("en");
    expect($(".lm-page-title").textContent).toBe(words["models.title"]);
    expect(app.S.get().language).toBe("en");
  });
});
