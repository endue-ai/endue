// @vitest-environment jsdom
// The elements' own words follow the page's language (DS-25); an app's words still win.
import { afterEach, expect, it } from "vitest";
import { defineElements } from "./index";
import { uiWord } from "./words";

defineElements();

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.lang = "";
});

it("words_follow_the_page_language_and_fall_back_to_english", () => {
  const node = document.createElement("div");
  document.body.append(node);
  expect(uiWord(node, "cancel")).toBe("Cancel");
  document.documentElement.lang = "ko";
  expect(uiWord(node, "cancel")).toBe("취소");
  document.documentElement.lang = "ko-KR";
  expect(uiWord(node, "dismiss")).toBe("닫기");
  document.documentElement.lang = "fr-CA";
  expect(uiWord(node, "dismiss")).toBe("Fermer");
  document.documentElement.lang = "es";
  expect(uiWord(node, "dismiss")).toBe("Dismiss");
});

it("a_language_change_redraws_the_words", async () => {
  const progress = document.createElement("desk-progress");
  progress.setAttribute("cancelable", "");
  const toast = document.createElement("desk-toast");
  document.body.append(progress, toast);
  expect(progress.shadowRoot?.querySelector("button")?.textContent).toBe("Cancel");
  document.documentElement.lang = "ko";
  await Promise.resolve();
  expect(progress.shadowRoot?.querySelector("button")?.textContent).toBe("취소");
  expect(toast.shadowRoot?.querySelector("[part=dismiss]")?.getAttribute("aria-label")).toBe(
    "닫기",
  );
});

it("progress_and_toast_say_their_defaults_in_korean", () => {
  document.documentElement.lang = "ko";
  const progress = document.createElement("desk-progress");
  progress.setAttribute("cancelable", "");
  const toast = document.createElement("desk-toast");
  document.body.append(progress, toast);
  expect(progress.shadowRoot?.querySelector("button")?.textContent).toBe("취소");
  expect(progress.shadowRoot?.querySelector("[role=progressbar]")?.getAttribute("aria-label")).toBe(
    "진행 상황",
  );
  expect(toast.shadowRoot?.querySelector("[part=dismiss]")?.getAttribute("aria-label")).toBe(
    "닫기",
  );
  const named = document.createElement("desk-progress");
  named.setAttribute("cancelable", "");
  named.setAttribute("cancel-label", "Stop");
  document.body.append(named);
  expect(named.shadowRoot?.querySelector("button")?.textContent).toBe("Stop");
});
