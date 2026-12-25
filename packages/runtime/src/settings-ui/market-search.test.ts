// @vitest-environment jsdom
// Settings › Market's search by what an app can do (#1957, ADR 0916): the core's market.search ranks
// what the field holds, and the list shows its order, with the commands an app's words met under it
// ("It can: …", its name taken off each title). Until the core answers, and when it cannot, the
// letters filter as before; an answer for an older query is dropped.
import type { MarketFound, MarketListing } from "@endue-ai/bridge";
import { StubError } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { ACME, listing, mountWith, search } from "./market-fixtures";

const CLOCK = listing("acme.clock", "app", ACME, {}, { name: "Clock", description: "Cities." });
const NOTES = listing("acme.notes", "app", ACME, {}, { name: "Notes", description: "Text." });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.replaceChildren();
});

const rows = (el: ParentNode) =>
  [...el.querySelectorAll<HTMLElement>(".market-entry")].map((row) => row.dataset.entry);
const does = (el: ParentNode, id: string) =>
  el.querySelector(`[data-entry="${id}"] .market-does`)?.textContent ?? null;

it("shows the core's order and the commands an app's words met", async () => {
  const asked: unknown[] = [];
  const found: MarketFound[] = [
    { listing: NOTES, score: 12, does: ["Notes: Find a meeting note", "Notes: Plan"] },
    { listing: CLOCK, score: 0, does: [] },
  ];
  const { panel } = mountWith([CLOCK, NOTES], {
    "market.search": (params) => {
      asked.push(params);
      return { entries: structuredClone(found) };
    },
  });
  await panel.ready;
  expect(rows(panel.el)).toEqual(["acme.clock", "acme.notes"]);
  search(panel.el, "meeting");
  await settle();
  expect(asked).toEqual([
    { query: "meeting", language: "en", scope: { permission: "app:manage" } },
  ]);
  expect(rows(panel.el)).toEqual(["acme.notes", "acme.clock"]);
  expect(does(panel.el, "acme.notes")).toBe("It can: Find a meeting note · Plan");
  expect(does(panel.el, "acme.clock")).toBeNull();
});

it("filters by the letters until the core answers, and drops an older answer", async () => {
  const waiting = new Map<string, (found: MarketFound[]) => void>();
  const { panel } = mountWith([CLOCK, NOTES], {
    "market.search": ({ query }) =>
      new Promise((resolve) => {
        waiting.set(query, (entries) => resolve({ entries }));
      }),
  });
  await panel.ready;
  search(panel.el, "clo");
  await settle();
  expect(rows(panel.el)).toEqual(["acme.clock"]);
  search(panel.el, "notes");
  await settle();
  expect(rows(panel.el)).toEqual(["acme.notes"]);
  waiting.get("notes")?.([{ listing: NOTES, score: 6, does: ["Notes: Keep a note"] }]);
  await settle();
  // The answer for "clo" comes last and is dropped.
  waiting.get("clo")?.([{ listing: CLOCK, score: 0, does: [] }]);
  await settle();
  expect(rows(panel.el)).toEqual(["acme.notes"]);
  expect(does(panel.el, "acme.notes")).toBe("It can: Keep a note");
});

it("keeps the letters when the core cannot search", async () => {
  const { panel } = mountWith([CLOCK, NOTES], {
    "market.search": () => {
      throw new StubError("unsupported", "market.search is not served");
    },
  });
  await panel.ready;
  search(panel.el, "Cities");
  await settle();
  expect(rows(panel.el)).toEqual(["acme.clock"]);
  expect(does(panel.el, "acme.clock")).toBeNull();
});

it("asks in the desk's language and says what it can do in Korean", async () => {
  const asked: Array<{ language?: string }> = [];
  const { panel } = mountWith(
    [CLOCK, NOTES],
    {
      "market.search": (params) => {
        asked.push(params);
        return { entries: [{ listing: CLOCK, score: 6, does: ["Clock: 회의 시간 찾기"] }] };
      },
    },
    "ko",
  );
  await panel.ready;
  search(panel.el, "회의");
  await settle();
  expect(asked[0]?.language).toBe("ko");
  expect(rows(panel.el)).toEqual(["acme.clock"]);
  expect(does(panel.el, "acme.clock")).toBe("할 수 있는 일: 회의 시간 찾기");
});

it("ignores an entry the list does not hold", async () => {
  const stray: MarketListing = listing("acme.stray", "app", ACME);
  const { panel } = mountWith([CLOCK, NOTES], {
    "market.search": () => ({ entries: [{ listing: stray, score: 9, does: [] }] }),
  });
  await panel.ready;
  search(panel.el, "nothing here");
  await settle();
  expect(rows(panel.el)).toEqual([]);
});
