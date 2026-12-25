// @vitest-environment jsdom
// What desk-markdown draws of tables, tasks and pictures, in a browser's own DOM.
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineElements } from "./index";
import type { DeskMarkdown, DeskMarkdownImages } from "./markdown";

defineElements();
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.lang = "";
});

function drawn(source: string, images: DeskMarkdownImages | null = null) {
  const node = document.createElement("desk-markdown") as DeskMarkdown;
  node.images = images;
  node.source = source;
  document.body.append(node);
  const root = node.shadowRoot as ShadowRoot;
  const body = root.querySelector(".body") as HTMLElement;
  return { node, body, all: (at: string) => [...body.querySelectorAll<HTMLElement>(at)] };
}

describe("desk-markdown draws", () => {
  it("a table with its heads, its cells and their sides", () => {
    const { all } = drawn("| 품목 | 값 |\n| :-- | --: |\n| **사과** | 1,000원 |\n| 배 |");
    expect(all("thead th").map((cell) => cell.textContent)).toEqual(["품목", "값"]);
    expect(all("thead th").map((cell) => cell.getAttribute("scope"))).toEqual(["col", "col"]);
    expect(all("tbody tr").map((row) => row.innerHTML)).toEqual([
      '<td data-align="left"><strong>사과</strong></td><td data-align="right">1,000원</td>',
      '<td data-align="left">배</td>',
    ]);
    expect(all(".table > table")).toHaveLength(1);
  });

  it("tasks as boxes that say whether they are done, in the page's language", async () => {
    const { all } = drawn("- [ ] 장보기\n- [x] 전화\n  1. [x] 예약\n- 그냥");
    const boxes = () => all(".box").map((box) => box.getAttribute("aria-label"));
    expect(all(".box").map((box) => box.getAttribute("role"))).toEqual(["img", "img", "img"]);
    expect(boxes()).toEqual(["Not done", "Done", "Done"]);
    expect(all(".task")).toHaveLength(3);
    expect(all("li")[3]?.textContent).toBe("그냥");
    // Nothing here can be pressed or reached with Tab: the box is a picture of the text's.
    expect(all("input, button, [tabindex]")).toEqual([]);
    document.documentElement.lang = "ko";
    await Promise.resolve();
    expect(boxes()).toEqual(["미완료", "완료", "완료"]);
  });

  it("lists in lists, where they start, struck words and rules", () => {
    const { body } = drawn("3. a\n   - b\n\n4. ~~c~~\n\n---");
    expect(body.innerHTML).toBe(
      '<ol start="3"><li>a<ul><li>b</li></ul></li><li><del>c</del></li></ol><hr>',
    );
  });

  it("no picture unless the page says where it is", () => {
    const { all } = drawn("![A bike](bike.png) ![](<사진 1.png>) ![](a/b%20c.png?x=1)");
    expect(all("img")).toEqual([]);
    expect(all(".alt").map((alt) => alt.textContent)).toEqual(["A bike", "사진 1.png", "b c.png"]);
  });

  it("a picture the page has, at once or later, and its words for one it has not", async () => {
    const images = vi.fn((address: string) => {
      if (address === "now.png") return "/_desk/file/1/now.png";
      if (address === "later.png") return Promise.resolve("/_desk/file/2/later.png");
      if (address === "failed.png") return Promise.reject(new Error("gone"));
      return address === "none.png" ? Promise.resolve(undefined) : undefined;
    });
    const source = "![N](now.png) ![L](later.png) ![F](failed.png) ![X](none.png) ![Y](not.png)";
    const { all } = drawn(source, images);
    const pictures = () =>
      all("img").map((one) => [one.getAttribute("alt"), one.getAttribute("src")]);
    expect(pictures()).toEqual([["N", "/_desk/file/1/now.png"]]);
    await vi.waitFor(() => expect(pictures()).toHaveLength(2));
    expect(pictures()[1]).toEqual(["L", "/_desk/file/2/later.png"]);
    expect(all(".alt").map((alt) => alt.textContent)).toEqual(["F", "X", "Y"]);
    expect(images.mock.calls.map(([address]) => address)).toEqual([
      "now.png",
      "later.png",
      "failed.png",
      "none.png",
      "not.png",
    ]);
    // One that does not load is its words again.
    all("img")[0]?.dispatchEvent(new Event("error"));
    expect(all("img, .alt").map((one) => one.localName)).toEqual([
      "span",
      "img",
      "span",
      "span",
      "span",
    ]);
  });

  it("nothing for a text that has gone when its picture comes", async () => {
    let answer = (_url: string) => {};
    const { node, all, body } = drawn(
      "![A](a.png)",
      () =>
        new Promise((done) => {
          answer = done;
        }),
    );
    const before = all(".alt")[0];
    node.source = "Other words";
    answer("/_desk/file/1/a.png");
    await Promise.resolve();
    expect(body.innerHTML).toBe("<p>Other words</p>");
    expect(before?.isConnected).toBe(false);
  });

  it("a long list, one item after another", () => {
    const { all } = drawn("- a\n".repeat(150_000));
    expect(all("li")).toHaveLength(150_000);
  }, 20_000);
});
