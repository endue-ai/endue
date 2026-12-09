// @vitest-environment jsdom
// The elements' own words follow the page's language (DS-25); an app's words still win.
import { afterEach, expect, it } from "vitest";
import { defineElements } from "./index";
import de from "./messages/de.json";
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

it("the_edit_tier_says_itself_in_the_page_language", async () => {
  const tier = document.createElement("desk-edit-tier");
  tier.setAttribute("tier", "read-only");
  document.body.append(tier);
  const label = () => tier.shadowRoot?.querySelector("[part=label]")?.textContent;
  expect(label()).toBe("Read-only");
  document.documentElement.lang = "de";
  await Promise.resolve();
  expect(label()).toBe("Schreibgeschützt");
  expect(tier.getAttribute("aria-label")).toMatch(/^Schreibgeschützt\. /);
});

it("the_universal_view_says_its_own_words_and_dates_in_the_page_language", async () => {
  const view = document.createElement("desk-universal-view");
  view.setAttribute("time-zone", "UTC");
  view.setAttribute("now", "2026-11-04T10:00:00Z");
  view.view = { type: "timeline", types: ["timeline", "detail", "agent"] };
  view.data = { entries: [{ id: "a", start: "2026-12-04" }, { title: "Ship" }] };
  document.body.append(view);
  const texts = (at: string) =>
    [...(view.shadowRoot?.querySelectorAll(at) ?? [])].map((node) => node.textContent);
  expect(texts("[role=tab]")).toEqual(["Timeline", "Detail", "Agent"]);
  document.documentElement.lang = "de";
  await Promise.resolve();
  expect(texts("[role=tab]")).toEqual([de["view.timeline"], de["view.detail"], de["view.agent"]]);
  expect(texts(".day")).toEqual(["Fr., 4. Dez.", de["view.noDate"]]);
  expect(texts(".time")).toEqual([de["view.allDay"]]);
  expect(texts(".entry-title")).toEqual([de["view.untitled"], "Ship"]);
  view.type = "detail";
  expect(texts("dt")[0]).toBe(de["role.start"]);
  view.type = "agent";
  expect(texts(".agent-head .summary")).toEqual(["0 von 2 erledigt"]);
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
