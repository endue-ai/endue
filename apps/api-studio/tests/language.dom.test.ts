// @vitest-environment jsdom
// The window in the page's language: the rail, its panel and the tab strip drawn again when the
// language changes, and a failure told in it while its data stays English.
import { beforeAll, beforeEach, expect, it } from "vitest";
import { failure } from "../ui/actions.js";
import { type App, createApp, type Tab } from "../ui/app.js";
import { responsePane } from "../ui/view-response.js";
import { sideBar } from "../ui/view-side.js";
import { tabStrip } from "../ui/view-tabs.js";
import { say, speak } from "./words";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => void speak());

const studio = (app: App = createApp()) => ({ app, ctx: {} });

it("the rail and its panel are drawn again in a new language", () => {
  const { rail, panel, relang } = sideBar(studio());
  const seen = () => [
    ...[rail.getAttribute("aria-label"), panel.getAttribute("aria-label")],
    ...[rail.querySelector(".as-rail-label")?.textContent, panel.querySelector("h2")?.textContent],
  ];
  const ids = ["side.sections", "side.panel", "history.title", "history.title"];
  expect(seen()).toEqual(ids.map((id) => say(id)));
  const korean = speak("ko");
  relang();
  expect(seen()).toEqual(ids.map((id) => korean.t(id)));
});

it("a new request is named in the language, and the strip follows a change of it", () => {
  const app = createApp();
  const strip = tabStrip(studio(app));
  const names = () => [...strip.el.querySelectorAll(".as-tab-name")].map((el) => el.textContent);
  const add = strip.el.querySelector<HTMLElement>(".as-newtab");
  add?.click();
  expect(names()).toEqual([say("request.untitled")]);
  app.blank({ name: "" });
  const german = speak("de");
  strip.redraw();
  expect(names()).toEqual([say("request.untitled"), german.t("request.untitled")]);
  expect(add?.title).toBe(german.t("tabs.new"));
});

it("a failure is told in the language; its data stays English", () => {
  const response = {
    ...failure("Only http:// and https:// URLs can be sent."),
    said: { id: "send.onlyHttp" },
  };
  const tab = { ...createApp().blank(), response } as Tab;
  const french = speak("fr");
  const { el } = responsePane(studio(), tab);
  const page = el.querySelector(".desk-error-page");
  expect(page?.querySelector("h2")?.textContent).toBe(french.t("res.failedTitle"));
  expect(page?.querySelector(".desk-error-cause")?.textContent).toBe(french.t("send.onlyHttp"));
  expect(tab.response?.error).toBe("Only http:// and https:// URLs can be sent.");
});

it("a send the person stopped is a plain line, not a failure", () => {
  const response = { ...failure("Cancelled."), said: { id: "send.cancelled" }, cancelled: true };
  const { el } = responsePane(studio(), { ...createApp().blank(), response } as Tab);
  expect(el.querySelector(".as-res-empty h3")?.textContent).toBe(say("res.cancelledTitle"));
  expect(el.querySelector(".desk-error-page")).toBeNull();
});
