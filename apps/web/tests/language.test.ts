// @vitest-environment jsdom
// The page in the desk's language: it follows a change where the person is, and what an agent reads
// stays in English.
import { beforeEach, expect, it, vi } from "vitest";
import { createView } from "../ui/view.js";
import { disk, english, file, inLanguage, loadPage, mount } from "./harness";

const FEED = file("~/Feeds/news.rss");
const BROKEN = file("~/Saved/broken.lnk");
const FRAME = "https://example.com/frame";
const ITEM = `&lt;p&gt;Story&lt;/p&gt;&lt;img src="https://example.com/a.png"&gt;&lt;iframe src="${FRAME}"&gt;&lt;/iframe&gt;`;
const FILES = {
  [FEED.path]: `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>
    <item><title>One</title></item>
    <item><pubDate>Tue, 03 Mar 2026 10:00:00 GMT</pubDate><description>${ITEM}</description></item>
    </channel></rss>`,
  [BROKEN.path]: "no shortcut",
};

const [german, japanese] = [inLanguage("de"), inLanguage("ja")];
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const shadow = () => byId("page").shadowRoot as ShadowRoot;
const entry = () => document.querySelectorAll<HTMLButtonElement>("button.entry")[1];
const day = (language: string) =>
  new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date("2026-03-03T10:00:00Z"),
  );

beforeEach(() => loadPage(document));

const open = () =>
  mount({
    language: "de",
    handlers: disk(FILES),
    view: (actions, messages) => createView(document, actions, messages),
  });

it("shows the desk's language and follows a change of it, without moving what is on screen", async () => {
  const { host, settle } = await open();
  expect(document.documentElement.lang).toBe("de");
  expect(byId("file-name").textContent).toBe(german("file.none"));
  expect(byId("open-file").textContent).toBe(german("empty.open"));

  await host.command("desk.files.visit", FEED);
  entry()?.click();
  await vi.waitFor(() => expect(shadow().querySelector("p")?.textContent).toBe("Story"));
  entry()?.focus();
  byId("page").scrollTop = 120;
  await expect(host.command("desk.files.save", FEED)).rejects.toThrow(german("status.readOnly"));

  /** What the window says, by the messages of one language. */
  const says = (t: typeof german, language: string) => {
    expect(byId("file-detail").textContent).toContain(t("format.rss"));
    expect(byId("entries").getAttribute("aria-label")).toBe(t("entries.items"));
    expect(byId("page").getAttribute("aria-label")).toBe(t("view.page"));
    expect(byId("source-toggle").textContent).toBe(t("view.source"));
    expect(entry()?.querySelector(".entry-title")?.textContent).toBe(t("entries.untitled"));
    expect(entry()?.querySelector(".entry-meta")?.textContent).toBe(day(language));
    expect(shadow().querySelector(".web-frame")?.textContent).toBe(t("page.frame", { src: FRAME }));
    expect(byId("bar").textContent).toBe(t("bar.remote", { count: 1 }));
    expect(byId("status").querySelector(".desk-error-title")?.textContent).toBe(
      t("status.readOnly"),
    );
  };
  await vi.waitFor(() => says(german, "de"));

  const [button, story] = [entry(), shadow().querySelector("p")];
  host.language("ja");
  await settle();
  says(japanese, "ja");
  expect(document.documentElement.lang).toBe("ja");
  expect(byId("open-file").textContent).toBe(japanese("empty.open"));
  // The same page and entry, where they were.
  expect(entry()).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(entry()?.getAttribute("aria-current")).toBe("true");
  expect(shadow().querySelector("p")).toBe(story);
  expect(byId("page").scrollTop).toBe(120);
});

it("says why a file cannot be shown in the desk's language, and to an agent in English", async () => {
  const { host, settle } = await open();
  await host.command("desk.files.visit", BROKEN);
  const says = (t: typeof german) => {
    const why = byId("details").querySelector(".desk-error-panel");
    expect(why?.querySelector(".desk-error-title")?.textContent).toBe(t("details.title"));
    expect(why?.querySelector(".desk-error-cause")?.textContent).toBe(t("reason.notShortcut"));
    expect([...byId("details").querySelectorAll(".fields dd")].map((el) => el.textContent)).toEqual(
      ["broken.lnk", t("size.bytes", { count: 11 }), t("format.lnk")],
    );
  };
  says(german);
  host.language("ja");
  await settle();
  says(japanese);
  expect(await host.command("endue.web.read")).toMatchObject({
    format: english("format.lnk"),
    reason: english("reason.notShortcut"),
  });
});
