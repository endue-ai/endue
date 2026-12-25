// @vitest-environment jsdom
// A book's markup and style text draw as the book's text, never as script (ADR 0044's rule for the
// Reader): the sanitizer's string reads back as the tree it wrote, a sheet never ends its element,
// and what is drawn keeps no event handler.
import { describe, expect, it } from "vitest";
import { createChapters, inert } from "../ui/chapters.js";
import { parseMarkup, sanitizeHtml } from "../ui/formats/sanitize.js";

const resolve = { image: () => undefined, link: () => undefined, style: {} } as never;

/** Every element of `root` with an event handler or a name outside a book's own. */
const handlers = (root: ParentNode) =>
  [...root.querySelectorAll("*")].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name)));

describe("a chapter's markup", () => {
  it("reads back as the tree the sanitizer wrote, whatever namespaces the book used", () => {
    const xhtml = `<html xmlns="http://www.w3.org/1999/xhtml"><body>
      <title xmlns="http://www.w3.org/2000/svg"><p xmlns="http://www.w3.org/1999/xhtml" title="&lt;/title&gt;&lt;img src=x onerror=x()&gt;">a</p></title>
      <svg xmlns="http://www.w3.org/2000/svg"><title>kept</title></svg>
      <p title="&lt;b&gt;'&quot;">b</p></body></html>`;
    const doc = parseMarkup(xhtml);
    const { html } = sanitizeHtml(doc.documentElement, resolve);
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(handlers(box)).toEqual([]);
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector("svg title")?.textContent).toBe("kept");
    expect(box.querySelectorAll("p")[1]?.getAttribute("title")).toBe(`<b>'"`);
  });

  it("draws a sheet as style text alone, and sweeps what runs from the drawn chapter", async () => {
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    scroller.append(host);
    document.body.replaceChildren(scroller);
    const chapters = createChapters(host, scroller, { moved() {}, go() {}, external() {} });
    const book = {
      chapters: [{ title: "One" }],
      chapter: async () => ({
        html: `<div class="body"><p>text</p></div>`,
        css: [`@keyframes x{</st</styleyle><img src=x onerror=x()>}`, "p { color: red }"],
        fonts: [],
      }),
    };
    const root = await chapters.show(book as never, 0);
    expect(root.querySelector("img")).toBeNull();
    expect([...root.querySelectorAll("style")].length).toBe(3);
    expect(root.querySelector(".reader-column p")?.textContent).toBe("text");

    const box = document.createElement("div");
    box.innerHTML = `<a href="javascript:x()" onclick="x()">a</a><img src="data:image/png;base64,AA" onerror="x()"><script>x()</script>`;
    inert(box);
    expect(handlers(box)).toEqual([]);
    expect(box.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(box.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AA");
    expect(box.querySelector("script")).toBeNull();
  });
});
