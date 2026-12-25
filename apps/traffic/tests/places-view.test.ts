// @vitest-environment jsdom
import { expect, it } from "vitest";
import { START } from "./fixtures";
import { $, $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const DAY = 24 * 3_600_000;
const text = (selector: string) => ($(selector).hidden ? "" : ($(selector).textContent ?? ""));
const rows = () => $$("#places .desk-list-row");
const shown = (el: HTMLElement) => !el.closest("[hidden]");

it("without a database destinations are Unplaced and one sentence offers the two ways to bring one", async () => {
  const window = await mount();
  expect(rows()).toHaveLength(4);
  for (const row of rows())
    expect(row.querySelector(".desk-list-desc")?.textContent).toMatch(/^Unplaced · /);
  expect($("#unplaced").hidden).toBe(false);
  expect($("#unplaced p").textContent).toBe(
    "Destinations are Unplaced: Traffic has no database of places. Choose one you have, or download one. It is read on this computer, and no address is sent anywhere.",
  );
  const offers = $$("#unplaced button");
  expect(offers.map((button) => button.dataset.act)).toEqual(["choose", "review"]);
  expect(offers.map((button) => button.textContent)).toEqual(["Choose a file…", "Download…"]);
  // No panel is empty or broken: the zones, the list and the totals are as they are with a database.
  expect($$("#zones li")).toHaveLength(2);
  expect(text("#count")).toBe("5 connections outside");
  expect($("#credit").hidden).toBe(true);
  expect($("#stale").hidden).toBe(true);
  expect($("#files").hidden).toBe(true);
  expect(text("#db-state")).toContain("No database is in use");
  expect(
    $$("#databases button")
      .filter(shown)
      .map((b) => b.textContent),
  ).toEqual(["Choose a file…", "Download…"]);

  const disk = createDisk();
  const placed = await mount({ disk, store: { places: inUse(disk) } });
  await placed.settle();
  expect(rows()).toHaveLength(4);
  expect($$("#zones li")).toHaveLength(2);
  expect(text("#count")).toBe("5 connections outside");
  expect($("#unplaced").hidden).toBe(true);
  placed.close();
  window.close();
});

it("the attribution of the file in use is in the footer and in About, and goes when the file is removed", async () => {
  const disk = createDisk();
  const attribution = "IP Geolocation by DB-IP (db-ip.com)";
  const store = { places: inUse(disk, undefined, { source: "dbip-country", attribution }) };
  const window = await mount({ disk, store });
  await window.settle();
  expect(text("#credit")).toContain(attribution);
  expect(text("#databases")).toContain(attribution);
  expect(text("#databases")).toContain("Test-City");
  $("#files button").click();
  await window.settle();
  expect(text("#credit")).toBe("");
  expect(text("#databases")).not.toContain(attribution);
  expect($("#unplaced").hidden).toBe(false);
  window.close();

  // A file the person brought, of no source Traffic knows, is credited with its own description.
  const theirs = createDisk();
  const own = await mount({ disk: theirs, store: { places: inUse(theirs) } });
  await own.settle();
  expect(text("#credit")).toContain("A made-up database for Traffic's tests, brought by you.");
  own.close();
});

it("a place is shown with the database's date and as approximate", async () => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  const said = rows().map((row) => row.textContent ?? "");
  expect(said.find((row) => row.includes("192.0.2.10"))).toContain(
    "Around Wellington, New Zealand · Example Net (AS64500)",
  );
  expect(said.find((row) => row.includes("203.0.113.9"))).toContain("Somewhere in Germany");
  expect(said.find((row) => row.includes("2001:db8::53"))).toContain("Around Seoul, South Korea");
  expect(text("#credit")).toContain(
    "Approximate places and networks, from a database of Nov 1, 2026.",
  );
  window.close();

  const korean = await mount({ disk, store: { places: inUse(disk) }, language: "ko" });
  await korean.settle();
  expect(text("#places")).toContain("뉴질랜드 웰링턴 부근");
  korean.close();
});

it("a file older than 90 days says so and offers the reviewed download", async () => {
  const disk = createDisk();
  const old = START - 100 * DAY;
  const store = { places: inUse(disk, undefined, { built: old, source: "dbip-country" }) };
  const window = await mount({ disk, store });
  await window.settle();
  expect(text("#stale")).toMatch(
    /The database of places and networks is from .+, more than 90 days ago/,
  );
  expect($("#stale button").textContent).toBe("Download a newer one");

  // Nothing is fetched by itself, over 100 days.
  window.hide();
  for (let day = 0; day < 100; day++) {
    window.clock.advance(DAY);
    await window.settle();
  }
  window.show();
  await window.settle();
  expect(window.calls.filter((one) => one.startsWith("net.") || one === "perm.request")).toEqual(
    [],
  );

  // Its button opens the review of that source, and fetches nothing either.
  $("#stale button").click();
  await window.settle();
  expect($("#review").hidden).toBe(false);
  expect($$("#offers li").map((li) => li.dataset.id)).toEqual(["dbip-country"]);
  expect(window.calls.filter((one) => one.startsWith("net.") || one === "perm.request")).toEqual(
    [],
  );
  window.close();

  // A file of no known source offers a newer file instead.
  const own = createDisk();
  const theirs = await mount({
    disk: own,
    store: { places: inUse(own, undefined, { built: old }) },
  });
  await theirs.settle();
  expect($("#stale button").textContent).toBe("Choose a newer file");
  theirs.close();
});
