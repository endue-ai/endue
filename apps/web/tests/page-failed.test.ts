// @vitest-environment jsdom
// A page that cannot be drawn: the window says so where the page would be, in the desk's language, with
// the program's own words behind Details, and the next file has the place again.
import { beforeEach, expect, it, vi } from "vitest";
import { createView } from "../ui/view.js";
import { disk, english, file, inLanguage, loadPage, mount } from "./harness";

vi.mock("../ui/page.js", () => ({
  startPage: () => {
    throw new TypeError("sheet is undefined");
  },
}));

const PAGE = file("~/Sites/a.html");
const LINK = file("~/Desktop/News.url");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const title = () => byId("page-failed").querySelector(".desk-error-title")?.textContent;

beforeEach(() => loadPage(document));

it("says that a page was not drawn in its place, and follows the desk's language", async () => {
  const { host, settle } = await mount({
    handlers: disk({
      [PAGE.path]: "<p>A</p>",
      [LINK.path]: "[InternetShortcut]\r\nURL=https://example.com/\r\n",
    }),
    view: (actions, messages) => createView(document, actions, messages),
  });
  await host.command("desk.files.visit", PAGE);
  await settle();
  const plain = (text: string) => text.replace(/\.$/, "");
  expect(byId("page").hidden).toBe(true);
  expect(byId("page-failed").className).toBe("desk-error-page");
  expect(title()).toBe(plain(english("page.failed")));
  expect(byId("page-failed").querySelector("details pre")?.textContent).toContain(
    "sheet is undefined",
  );
  host.language("ko");
  await settle();
  expect(title()).toBe(plain(inLanguage("ko")("page.failed")));

  await host.command("desk.files.visit", LINK);
  expect(byId("page-failed").hidden).toBe(true);
  expect(byId("card").hidden).toBe(false);
});
