// @vitest-environment jsdom
import { expect, it } from "vitest";
import { RING_MS } from "../ui/view.js";
import { macos } from "./fixtures";
import { $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const isNew = () =>
  $$("#places .traffic-row")
    .filter((row) => !row.querySelector<HTMLElement>(".traffic-new")?.hidden)
    .map((row) => row.dataset.id ?? "")
    .sort();
const rings = (window: Awaited<ReturnType<typeof mount>>) =>
  window.stage.globe
    .scene()
    .rings.map(({ id }) => id)
    .sort();

it("an owner's first time at a network gets one ring and New until its row is opened", async () => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  const ids = window.stage
    .rows()
    .map(({ id }) => id)
    .sort();
  expect(ids).toHaveLength(4);
  expect(rings(window)).toEqual(ids);
  expect(isNew()).toEqual(ids);
  expect($$("#places .traffic-new").filter((word) => !word.hidden)[0]?.textContent).toBe("New");
  // The ring is drawn once: it ends, and the next looks bring no other.
  await window.pass(RING_MS + 2_000, 500);
  expect(rings(window)).toEqual([]);
  expect(isNew()).toEqual(ids);

  // Opening a row's detail ends its New, and that is kept.
  const [first] = $$("#places .traffic-row");
  first?.querySelector("button")?.click();
  await window.settle();
  const opened = first?.dataset.id ?? "";
  expect(isNew()).toEqual(ids.filter((id) => id !== opened));
  const kept = Object.fromEntries(window.store);
  window.close();

  const again = await mount({ disk, store: kept });
  await again.settle();
  expect(again.stage.rows()).toHaveLength(4);
  expect(rings(again)).toEqual([]);
  expect(isNew()).toEqual(ids.filter((id) => id !== opened));
  again.close();
});

it("a second owner reaching the same network gets its own", async () => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  await window.pass(RING_MS + 1_000, 500);
  expect(rings(window)).toEqual([]);
  // make, of run-7, reaches Sample Cloud, which the claude agent reached already.
  window.computer.connections = macos.looks[1] ?? "";
  await window.pass(2_000, 500);
  const make = window.stage.rows().find((row) => row.address === "198.51.100.80");
  const agent = window.stage.rows().find((row) => row.address === "198.51.100.7");
  expect(make?.where).toMatchObject({ network: { number: 64501 } });
  expect(agent?.where).toMatchObject({ network: { number: 64501 } });
  expect(rings(window)).toEqual([make?.id]);
  expect(isNew()).toContain(make?.id);
  window.close();
});
