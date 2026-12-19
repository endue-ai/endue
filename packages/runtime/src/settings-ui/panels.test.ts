// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { findSections, type SettingsSection, settingsPanel } from "./panels";

describe("settings search", () => {
  it.each<[string, SettingsSection]>([
    ["화면 모드", "appearance"],
    ["Auto", "appearance"],
    ["dark mode", "appearance"],
    ["wallpaper", "appearance"],
    ["연못", "appearance"],
    ["Aurora", "appearance"],
    ["increase contrast", "accessibility"],
    ["대비 증가", "accessibility"],
    ["방해금지 모드", "notifications"],
    ["이 기기의 설정", "general"],
    ["Press a shortcut", "keyboard"],
    ["Turn apps on or off", "apps"],
    ["앱 켜고 끄기", "apps"],
    ["notification history", "notifications"],
  ])("finds %s in %s from displayed copy", (query, section) => {
    expect(findSections(query)).toContain(section);
  });

  it.each<[string, SettingsSection]>([
    ["preferences", "general"],
    ["theme", "appearance"],
    ["bindings", "keyboard"],
    ["focus", "notifications"],
    ["animation", "accessibility"],
    ["키바인딩", "keyboard"],
  ])("keeps the existing %s keyword for %s", (query, section) => {
    expect(findSections(query)).toContain(section);
  });

  it("matches case insensitively and returns no unrelated sections", () => {
    expect(findSections("  INCREASE   CONTRAST  ")).toContain("accessibility");
    expect(findSections("unfindable setting")).toEqual([]);
  });

  it("selects appearance first when searching for 화면", () => {
    expect(findSections("화면")[0]).toBe("appearance");
  });
});

it("offers static and live wallpaper choices in Appearance and saves a selection", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "en", () => {});
  const select = el.querySelector<HTMLSelectElement>('[aria-label="Wallpaper"]');
  if (!select) throw new Error("Wallpaper chooser is missing");
  expect([...select.options].map((option) => option.value)).toEqual([
    "theme",
    "grid",
    "pond",
    "aurora",
  ]);
  select.value = "pond";
  select.dispatchEvent(new Event("change"));
  expect(settings.get("desk.wallpaper.scene")).toBe("pond");
});

it("offers how the desk's edges show what they hold in Appearance (ADR 0816)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "ko", () => {});
  const select = el.querySelector<HTMLSelectElement>('[data-key="desk.shell.edges"]');
  if (!select) throw new Error("Edges chooser is missing");
  expect(select.value).toBe("one");
  expect([...select.options].map((option) => option.textContent)).toEqual([
    "한 곳에 하나씩",
    "모두 보이기",
  ]);
  select.value = "all";
  select.dispatchEvent(new Event("change"));
  expect(settings.get("desk.shell.edges")).toBe("all");
  expect(findSections("가장자리")).toContain("appearance");
});

it("offers the edges' button names for the first week, always or never (ADR 0817)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "ko", () => {});
  const select = el.querySelector<HTMLSelectElement>('[data-key="desk.shell.names"]');
  if (!select) throw new Error("Names chooser is missing");
  expect(select.value).toBe("week");
  expect([...select.options].map((option) => option.textContent)).toEqual([
    "처음 7일",
    "항상",
    "끄기",
  ]);
  select.value = "off";
  select.dispatchEvent(new Event("change"));
  expect(settings.get("desk.shell.names")).toBe("off");
  expect(findSections("이름표")).toContain("appearance");
});
