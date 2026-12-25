// @vitest-environment jsdom
// The pager over a table's rows and over a console's result: a way that goes nowhere is out, and the
// focus does not go with it.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { turnable } from "../ui/view-bars.js";

const html = readFileSync("apps/database/ui/index.html", "utf8");
const pages = (id: string) => {
  const pager = document.querySelector(`${id} [data-message-aria-label="index.pages"], ${id}`);
  const [back, on] = (pager as Element).querySelectorAll<HTMLButtonElement>(
    "[data-page], [data-console-page]",
  );
  return { pager: pager as Element, back: back as HTMLButtonElement, on: on as HTMLButtonElement };
};

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

describe.each(["#table-bar", "#console-pages"])("the pager of %s", (id) => {
  it("goes back from any page but the first, and on while something follows", () => {
    const { pager, back, on } = pages(id);
    turnable(pager, false, true);
    expect([back.disabled, on.disabled]).toEqual([true, false]);
    turnable(pager, true, true);
    expect([back.disabled, on.disabled]).toEqual([false, false]);
    turnable(pager, true, false);
    expect([back.disabled, on.disabled]).toEqual([false, true]);
  });

  it("keeps the focus in the pager when the way the person went ends", () => {
    const { pager, back, on } = pages(id);
    for (const box of document.querySelectorAll<HTMLElement>("[hidden]")) box.hidden = false;
    turnable(pager, true, true);
    on.focus();
    turnable(pager, true, false);
    expect(document.activeElement).toBe(back);
    turnable(pager, false, true);
    expect(document.activeElement).toBe(on);
    turnable(pager, true, true);
    expect(document.activeElement).toBe(on);
  });
});
