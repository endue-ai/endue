// @vitest-environment jsdom
import { expect, it } from "vitest";
import { matching } from "../ui/model.js";
import { createWords } from "../ui/words.js";
import { $, $$, crowd, mount, view, words } from "./harness";

it("300 listeners among 2,000 processes: the list holds only the rows in view, and a filter is one pass", async () => {
  const window = await mount({ computer: crowd(300, 2_000) });
  expect(window.app.state.rows).toHaveLength(300);
  view("list");
  const rows = () => $$("#rows [data-id]");
  const held = rows().length;
  expect(held).toBeGreaterThan(10);
  expect(held).toBeLessThan(50);
  expect($("#list").getAttribute("aria-rowcount")).toBe("301");
  const first = rows()[0]?.dataset.id;
  const scroller = $("#rows");
  scroller.scrollTop = 5_000;
  scroller.dispatchEvent(new Event("scroll"));
  expect(rows().length).toBeLessThan(50);
  expect(rows().map((row) => row.dataset.id)).not.toContain(first);
  scroller.scrollTop = 1e9;
  scroller.dispatchEvent(new Event("scroll"));
  expect(rows().at(-1)?.dataset.id).toBe(window.app.state.shown.at(-1)?.id);

  // Typing narrows it without another sample.
  const taken = window.samples().length;
  const text = $<HTMLInputElement>("#text");
  text.value = "329";
  text.dispatchEvent(new Event("input", { bubbles: true }));
  expect(window.app.state.shown).toHaveLength(10);
  expect(window.samples()).toHaveLength(taken);

  let looked = 0;
  const counted = window.app.state.rows.map((row) =>
    Object.defineProperty({ ...row }, "reach", {
      get() {
        looked += 1;
        return row.reach;
      },
    }),
  );
  const say = createWords(await words());
  expect(matching(counted, { network: true }, say)).toEqual([]);
  expect(looked).toBe(300);
  window.close();
});
