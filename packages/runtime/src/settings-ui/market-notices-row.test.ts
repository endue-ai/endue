// @vitest-environment jsdom
// Settings › Market's switch for update notices (ADR 0913): it shows desk.market.update-notices,
// keeps a change as the core settings are, follows a change made elsewhere, in every language.
import { LANGUAGES } from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { AUTO_UPDATE } from "../market-auto";
import { UPDATE_NOTICES } from "../market-watch";
import { Settings } from "../settings";
import { settingsText } from "./copy";
import { marketNoticesRow } from "./market-notices-row";

function mounted(value?: boolean, language: (typeof LANGUAGES)[number] = "en") {
  const settings = new Settings();
  settings.setDefaults({ [UPDATE_NOTICES]: { kind: "boolean", default: true } });
  if (value !== undefined) settings.setLayer("profile", { [UPDATE_NOTICES]: value });
  const kept: Array<[string, unknown]> = [];
  const preferences = {
    set: (key: string, next: unknown) => {
      kept.push([key, next]);
      settings.set(key, next);
    },
  };
  const el = marketNoticesRow({ settings, preferences, language });
  document.body.replaceChildren(el);
  const box = el.querySelector<HTMLInputElement>("input[type=checkbox]");
  if (!box) throw new Error("no switch");
  return { el, box, settings, kept };
}

it("shows the setting, on by default, and off when it is off", () => {
  expect(mounted().box.checked).toBe(true);
  expect(mounted(false).box.checked).toBe(false);
});

it("keeps a change with the preferences", () => {
  const { box, kept, settings } = mounted();
  box.checked = false;
  box.dispatchEvent(new Event("change"));
  expect(kept).toEqual([[UPDATE_NOTICES, false]]);
  expect(settings.get(UPDATE_NOTICES)).toBe(false);
});

it("follows a change made elsewhere", () => {
  const { box, settings } = mounted();
  settings.setLayer("profile", { [UPDATE_NOTICES]: false });
  expect(box.checked).toBe(false);
});

it("is the kit's switch named by its words, in every language", () => {
  for (const language of LANGUAGES) {
    const { el, box } = mounted(undefined, language);
    const words = settingsText(language, "market.updateNotices");
    expect(words).not.toBe("market.updateNotices");
    expect(box.classList.contains("desk-check")).toBe(true);
    expect(box.getAttribute("role")).toBe("switch");
    expect(box.getAttribute("aria-label")).toBe(words);
    expect(el.textContent).toContain(words);
    expect(el.textContent).toContain(settingsText(language, "market.updateNoticesHint"));
  }
  expect(settingsText("ko", "market.updateNotices")).toBe("앱 업데이트가 나오면 알려 주기");
});

it("puts the automatic updates switch beside it, kept and followed, in every language", () => {
  for (const language of LANGUAGES) {
    const settings = new Settings();
    settings.setDefaults({
      [UPDATE_NOTICES]: { kind: "boolean", default: true },
      [AUTO_UPDATE]: { kind: "boolean", default: true },
    });
    const kept: Array<[string, unknown]> = [];
    const preferences = {
      set: (key: string, next: unknown) => {
        kept.push([key, next]);
        settings.set(key, next);
      },
    };
    const el = marketNoticesRow({ settings, preferences, language });
    document.body.replaceChildren(el);
    const boxes = [...el.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes.map((b) => b.dataset.key)).toEqual([
      `setting-${UPDATE_NOTICES}`,
      `setting-${AUTO_UPDATE}`,
    ]);
    const [, auto] = boxes;
    if (!auto) throw new Error("no automatic updates switch");
    const words = settingsText(language, "market.autoUpdate");
    expect(words).not.toBe("market.autoUpdate");
    expect(auto.getAttribute("aria-label")).toBe(words);
    expect(el.textContent).toContain(settingsText(language, "market.autoUpdateHint"));
    expect(auto.checked).toBe(true);
    auto.checked = false;
    auto.dispatchEvent(new Event("change"));
    expect(kept).toEqual([[AUTO_UPDATE, false]]);
    settings.setLayer("profile", { [AUTO_UPDATE]: true });
    settings.set(AUTO_UPDATE, true);
    expect(auto.checked).toBe(true);
  }
  expect(settingsText("ko", "market.autoUpdate")).toBe("마켓 앱을 알아서 업데이트하기");
});
