// @vitest-environment jsdom
import { APP_HUES } from "@endue-ai/ui";
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { findPlace, findSections, placeOf, type SettingsSection, settingsPanel } from "./panels";
import { rowPlace } from "./places";

describe("settings search", () => {
  it.each<[string, SettingsSection]>([
    ["화면 모드", "appearance"],
    ["Auto", "appearance"],
    ["dark mode", "appearance"],
    ["wallpaper", "appearance"],
    ["연못", "appearance"],
    ["Aurora", "appearance"],
    ["increase contrast", "appearance"],
    ["대비 증가", "appearance"],
    ["방해금지 모드", "general"],
    ["데스크 언어", "general"],
    ["Press a shortcut", "keyboard"],
    ["Your apps and their settings", "apps"],
    ["설치한 앱", "apps"],
    ["Manage apps", "apps"],
    ["앱 관리", "apps"],
    ["notification history", "general"],
    ["hand gestures", "keyboard"],
    ["Pair a phone", "connections"],
    ["init.yaml", "advanced"],
    ["response time", "advanced"],
  ])("finds %s in %s from displayed copy", (query, section) => {
    expect(findSections(query)).toContain(section);
  });

  it.each<[string, SettingsSection]>([
    ["preferences", "general"],
    ["theme", "appearance"],
    ["bindings", "keyboard"],
    ["focus", "general"],
    ["animation", "appearance"],
    ["키바인딩", "keyboard"],
  ])("keeps the existing %s keyword for %s", (query, section) => {
    expect(findSections(query)).toContain(section);
  });

  it("matches case insensitively and returns no unrelated sections", () => {
    expect(findSections("  INCREASE   CONTRAST  ")).toContain("appearance");
    expect(findSections("unfindable setting")).toEqual([]);
  });

  it("opens Appearance first when searching for 화면, its name", () => {
    expect(findPlace("화면")[0]).toEqual({ section: "appearance" });
    expect(findPlace("Advanced")[0]).toEqual({ section: "advanced" });
  });

  it("opens the tab that holds the words: Market, Hand gestures, Brain", () => {
    expect(findPlace("market")).toContainEqual({ section: "apps", tab: "market" });
    expect(findPlace("손 제스처")).toContainEqual({ section: "keyboard", tab: "hands" });
    expect(findPlace("openrouter")).toEqual([{ section: "voice", tab: "brain" }]);
  });
});

describe("where an old section opens (ADR 0945)", () => {
  it.each<[string, ReturnType<typeof placeOf>]>([
    ["brain", { section: "voice", tab: "brain" }],
    ["hands", { section: "keyboard", tab: "hands" }],
    ["market", { section: "apps", tab: "market" }],
    ["notifications", { section: "general" }],
    ["accessibility", { section: "appearance" }],
    ["phone", { section: "connections" }],
    ["voice", { section: "voice" }],
    ["keyboard", { section: "keyboard" }],
  ])("%s opens its place", (id, place) => {
    expect(placeOf(id)).toEqual(place);
  });

  it("takes a tab the section has, and leaves out one it has not", () => {
    expect(placeOf("voice", "work")).toEqual({ section: "voice", tab: "work" });
    expect(placeOf("keyboard", "market")).toEqual({ section: "keyboard" });
    expect(placeOf("general", "work")).toEqual({ section: "general" });
  });

  it("opens a row that left General where it is now: Eris's Work tab", () => {
    for (const row of ["desk.eris.approvals", "desk.eris.send-pause", "desk.eris.work-rules"]) {
      expect(rowPlace("general", row), row).toEqual({ section: "voice", tab: "work" });
      expect(rowPlace(undefined, row), row).toEqual({ section: "voice", tab: "work" });
      // Asked for where it is, it is no move.
      expect(rowPlace("voice", row), row).toBeUndefined();
    }
    expect(rowPlace("general", "desk.notify.dnd")).toBeUndefined();
    expect(rowPlace("general", "constructor")).toBeUndefined();
    expect(rowPlace("general", 3)).toBeUndefined();
  });

  it("opens nothing for an id no section had, or a value that is not a name", () => {
    for (const id of ["", "Voice", "settings", "constructor", "toString", 3, null, undefined]) {
      expect(placeOf(id), String(id)).toBeUndefined();
    }
  });
});

it("keeps General to the desk's language, its notifications and its version", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("general", settings, "en");
  expect([...el.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Notifications on this desk",
  ]);
  expect(el.querySelector('[data-key="desk.eris.approvals"]')).toBeNull();
  document.body.replaceChildren(el);
  const dnd = el.querySelector<HTMLElement>('[data-key="dnd"]');
  dnd?.click();
  expect(settings.get("desk.notify.dnd")).toBe(true);
});

it("holds contrast and motion in Appearance, under Accessibility", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "ko");
  const heads = [...el.querySelectorAll("h3")].map((h) => h.textContent);
  expect(heads.at(-1)).toBe("손쉬운 사용");
  expect(heads).not.toContain("화면");
});

it("offers static and live wallpaper choices in Appearance and saves a selection", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "en");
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

it("turns the colour behind an app's icon off and on in Appearance, with a mark of each colour (ADR 0944)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const draw = () => settingsPanel("appearance", settings, "ko");
  const toggle = () => {
    document.body.replaceChildren(draw());
    const found = document.querySelector<HTMLInputElement>('[data-key="desk.theme.app-colors"]');
    if (!found) throw new Error("the switch is missing");
    return found;
  };
  expect(toggle().getAttribute("role")).toBe("switch");
  expect(toggle().getAttribute("aria-label")).toBe("아이콘에 앱 색 넣기");
  expect(toggle().checked).toBe(true);
  toggle().click();
  expect(settings.get("desk.theme.app-colors")).toBe(false);
  expect(toggle().checked).toBe(false);
  toggle().click();
  expect(settings.get("desk.theme.app-colors")).toBe(true);
  // One of each kind of work, whichever apps are installed.
  const marks = [...draw().querySelectorAll(".settings-app-marks .desk-app-mark")];
  expect(marks.map((mark) => mark.getAttribute("data-hue"))).toEqual([...APP_HUES]);
  expect(findSections("앱 아이콘")).toContain("appearance");
});

it("offers how the desk's edges show what they hold in Appearance (ADR 0816)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "ko");
  const select = el.querySelector<HTMLSelectElement>('[data-key="desk.shell.edges"]');
  if (!select) throw new Error("Edges chooser is missing");
  // Five places stay and Eris holds the rest (ADR 0841): the default, and the first offered.
  expect(select.value).toBe("eris");
  expect([...select.options].map((option) => option.textContent)).toEqual([
    "다섯 자리, 나머지는 Eris",
    "한 곳에 하나씩",
    "모두 보이기",
  ]);
  select.value = "all";
  select.dispatchEvent(new Event("change"));
  expect(settings.get("desk.shell.edges")).toBe("all");
  select.value = "one";
  select.dispatchEvent(new Event("change"));
  expect(settings.get("desk.shell.edges")).toBe("one");
  expect(findSections("가장자리")).toContain("appearance");
});

it("names the third way of the edges in every language of the desk (ADR 0841)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const said = (["en", "ko", "ja", "zh", "fr", "de"] as const).map((lang) => {
    const el = settingsPanel("appearance", settings, lang);
    return el.querySelector('[data-key="desk.shell.edges"] option[value="eris"]')?.textContent;
  });
  expect(said).toEqual([
    "Five places, Eris holds the rest",
    "다섯 자리, 나머지는 Eris",
    "5 か所、ほかは Eris",
    "五处，其余交给 Eris",
    "Cinq endroits, Eris tient le reste",
    "Fünf Orte, den Rest hält Eris",
  ]);
});

it("offers the edges' button names for the first week, always or never (ADR 0817)", () => {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const el = settingsPanel("appearance", settings, "ko");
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
