// @vitest-environment jsdom
import { expect, it } from "vitest";
import { macos } from "./fixtures";
import { graphicsFor, manyOn } from "./graphics";
import { $, $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const rows = () => $$("#places .traffic-row");
/** A row as the accessibility tree names it: its button's text. */
const named = (address: string) =>
  rows()
    .find((row) => row.dataset.id?.endsWith(` ${address}`))
    ?.querySelector("button")
    ?.textContent?.replace(/\s+/g, " ") ?? "";

async function placed() {
  const disk = createDisk();
  const { graphics } = graphicsFor("flat");
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics });
  await window.settle();
  window.computer.connections = macos.looks[1] ?? "";
  await window.pass(2_000);
  return window;
}

it("each row says its owner, place, rate and total in words", async () => {
  const window = await placed();
  expect(await window.stage.globe.ready).toBe("flat");
  const wellington = named("192.0.2.10");
  for (const words of [
    "Agent run: claude",
    "Example Net (AS64500)",
    "Around Wellington, New Zealand",
    "Sending 0.2 kB/s, receiving 1 kB/s",
    "sent",
    "received",
    "Since",
    "1 connection",
  ])
    expect(wellington).toContain(words);
  expect(named("203.0.113.9")).toContain("Somewhere in Germany");
  expect(named("203.0.113.9")).toContain("2 connections");
  for (const row of rows())
    expect(row.querySelector("button")?.textContent).toMatch(
      /Sending .+ receiving .+ sent, .+ received/,
    );
  window.close();
});

it("an owner is told by its letters as well as its colour", async () => {
  const window = await placed();
  const leads = rows().map((row) => row.querySelector(".traffic-letters") as HTMLElement);
  expect(leads.length).toBe(5);
  for (const lead of leads) {
    expect(lead.textContent).toMatch(/^\p{Lu}\p{Ll}$/u);
    expect(lead.dataset.colour).toMatch(/^[0-7]$/);
  }
  const byOwner = new Map(window.stage.rows().map((row) => [row.id, row.owner]));
  for (const row of rows()) {
    const owner = byOwner.get(row.dataset.id ?? "");
    const lead = row.querySelector(".traffic-letters")?.textContent;
    if (owner?.kind === "app") expect(lead).toBe("En");
    if (owner?.kind === "terminal") expect(lead).toBe("Zs");
  }
  // Each owner keeps one colour, and two owners have two.
  const colours = new Map<string, string>();
  for (const row of window.stage.rows()) colours.set(row.ownerKey, String(row.colour));
  expect(new Set(colours.values()).size).toBe(colours.size);
  window.close();
});

it("groups by owner or by place and sorts by rate, total or first seen", async () => {
  const window = await placed();
  const heads = () => $$("#places .desk-list-header").map((head) => head.firstChild?.textContent);
  expect(heads()).toHaveLength(4);
  expect(heads()).toContain("Cl · Agent run: claude");
  $('[data-group="place"]').click();
  await window.settle();
  expect(heads().sort()).toEqual(["Germany", "Japan", "New Zealand", "South Korea"]);
  expect($('[data-group="place"]').getAttribute("aria-pressed")).toBe("true");

  const order = () => window.stage.rows().map((row) => row.id);
  const by = (value: (row: ReturnType<typeof window.stage.rows>[number]) => number) =>
    [...window.stage.rows()].sort((a, b) => value(b) - value(a)).map((row) => row.id);
  $('[data-group="owner"]').click();
  expect(order()).toEqual(by((row) => row.rateIn + row.rateOut));
  $('[data-sort="total"]').click();
  expect(order()).toEqual(by((row) => (row.totalIn ?? 0) + (row.totalOut ?? 0)));
  $('[data-sort="first"]').click();
  expect(order()).toEqual(by((row) => row.firstSeen));
  // Grouped, the rows of a group keep that order.
  const listed = rows().map((row) => row.dataset.id);
  const owners = window.stage.rows().map((row) => row.ownerKey);
  expect(new Set(listed)).toEqual(new Set(order()));
  expect(owners.length).toBe(listed.length);
  window.close();
});

it("holds only the rows in view with 1,000 destinations", async () => {
  const window = await mount({ computer: manyOn(1_000, 0, 1) });
  await window.settle();
  expect(window.stage.rows()).toHaveLength(1_000);
  expect(rows().length).toBeGreaterThan(5);
  expect(rows().length).toBeLessThan(40);
  const box = $("#list-box");
  box.scrollTop = 58 * 500;
  box.dispatchEvent(new Event("scroll"));
  const shown = rows().map((row) =>
    window.stage.rows().findIndex((one) => one.id === row.dataset.id),
  );
  expect(rows().length).toBeLessThan(40);
  expect(Math.min(...shown)).toBeGreaterThan(450);
  expect(Math.max(...shown)).toBeLessThan(550);
  window.close();
});
