// @vitest-environment jsdom
// The whole window follows a change of the page's language: its texts are drawn again from the
// state, and what the person typed, where they scrolled and where the caret is stay.
import { beforeAll, expect, it } from "vitest";
import { createStudio } from "../ui/studio.js";
import { say, speak } from "./words";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

it("shows the home page in German and keeps the typed URL, caret and focus through a change to Korean", async () => {
  const german = speak("de");
  document.body.replaceChildren();
  const ctx = {
    appId: "endue.api-studio",
    bridge: { onEvent: () => () => {}, call: async () => ({}) },
    state: { get: () => undefined, set: () => {} },
    commands: { on: () => {} },
    surface: {},
  };
  const studio = createStudio(ctx, document);
  await studio.start();
  const home = () => document.querySelector(".as-home-text strong")?.textContent;
  expect(home()).toBe(german.t("studio.newRequest"));
  expect(say("studio.newRequest")).toBe("New request");
  expect(home()).not.toBe("New request");

  document.querySelector<HTMLElement>(".as-home-card")?.click();
  const field = document.querySelector<HTMLInputElement>(".as-urlbar input, input.as-url");
  expect(field).not.toBeNull();
  if (!field) return;
  field.focus();
  field.value = "https://example.com/typed";
  field.setSelectionRange(5, 9);
  const tabName = () => document.querySelector(".as-tab-name")?.textContent;
  expect(tabName()).toBe(german.t("request.untitled"));

  const korean = speak("ko");
  studio.relang();
  const after = document.querySelector<HTMLInputElement>(".as-urlbar input, input.as-url");
  expect(after?.value).toBe("https://example.com/typed");
  expect(document.activeElement).toBe(after);
  expect([after?.selectionStart, after?.selectionEnd]).toEqual([5, 9]);
  expect(tabName()).toBe(korean.t("request.untitled"));
  expect(document.querySelector(".as-rail-label")?.textContent).toBe(korean.t("rail.collections"));
});
