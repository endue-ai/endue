// @vitest-environment jsdom
import { expect, it } from "vitest";
import { projectionOf } from "../ui/geo.js";
import { MINUTE } from "../ui/journal-lines.js";
import { SPAN } from "../ui/scrubber.js";
import { macos } from "./fixtures";
import { graphicsFor } from "./graphics";
import { $, $$, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

type Window = Awaited<ReturnType<typeof mount>>;
const listed = () =>
  $$("#places .traffic-row")
    .map((row) => row.dataset.id ?? "")
    .sort();
const drawn = (window: Window) => {
  const scene = window.stage.globe.scene();
  return [...scene.arcs, ...scene.marks].map(({ id }) => id).sort();
};

it("the list and the globe hold the same set at every sample and scrubber position", async () => {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  const seen = new Set<string>();
  for (const look of macos.looks) {
    window.computer.connections = look;
    await window.pass(2_000);
    expect(listed().length).toBeGreaterThan(0);
    expect(listed()).toEqual(drawn(window));
    for (const id of listed()) seen.add(id);
  }
  expect(seen.size).toBe(5);
  // A minute later the first minutes are in the journal: each one, scrubbed to, is the same in both.
  await window.pass(2 * MINUTE, 2_000);
  const now = Math.floor(window.clock.now() / MINUTE) * MINUTE;
  const minutes = [
    ...new Set(window.app.lines(now - SPAN * MINUTE, now).map((line) => Date.parse(line.minute))),
  ];
  expect(minutes.length).toBeGreaterThanOrEqual(2);
  const range = $<HTMLInputElement>("#scrub");
  for (const minute of minutes) {
    range.value = String(SPAN - (now - minute) / MINUTE);
    range.dispatchEvent(new Event("input"));
    await window.settle();
    expect(window.stage.view.state.at).toBe(minute);
    expect(listed().length).toBeGreaterThan(0);
    expect(listed()).toEqual(drawn(window));
  }
  window.close();
});

it("selecting in one selects in the other", async () => {
  const disk = createDisk();
  const { graphics } = graphicsFor("flat");
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics });
  await window.settle();
  await window.stage.globe.ready;

  // A row chosen marks its arc.
  const row = $$("#places .traffic-row").find((one) => one.dataset.id?.endsWith("192.0.2.10"));
  row?.querySelector("button")?.click();
  await window.settle();
  const id = row?.dataset.id;
  const chosen = window.stage.globe.scene().arcs.filter((arc) => arc.chosen);
  expect(chosen.map((arc) => arc.id)).toEqual([id]);
  expect(row?.querySelector("button")?.getAttribute("aria-current")).toBe("true");

  // A pick on the globe chooses the row of the place under it.
  const tokyo = window.stage.globe.scene().arcs.find((arc) => arc.id.endsWith("198.51.100.7"));
  if (!tokyo) throw new Error("no arc to Tokyo");
  const at = projectionOf("flat", window.stage.globe.look, 640, 480).point(
    tokyo.to[0],
    tokyo.to[1],
  );
  const box = $("#globe-box");
  for (const type of ["pointerdown", "pointerup"])
    box.dispatchEvent(new MouseEvent(type, { clientX: at[0], clientY: at[1], bubbles: true }));
  await window.settle();
  expect(window.stage.view.state.selected).toBe(tokyo.id);
  const picked = $$("#places .traffic-row").find((one) => one.dataset.id === tokyo.id);
  expect(picked?.querySelector("button")?.getAttribute("aria-current")).toBe("true");
  expect(
    window.stage.globe
      .scene()
      .arcs.filter((arc) => arc.chosen)
      .map((arc) => arc.id),
  ).toEqual([tokyo.id]);
  expect($("#detail").hidden).toBe(false);
  window.close();
});
