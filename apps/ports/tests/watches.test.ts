// @vitest-environment jsdom
import { expect, it } from "vitest";
import { $, $$, json, mount, view } from "./harness";
import { WATCH } from "./watching";

const OFFERED = [
  { ...WATCH.network(), on: false },
  { ...WATCH.age(30), on: false },
  { ...WATCH.memory(500), on: false },
];

const switches = () => $$("#watches input[role=switch]") as HTMLInputElement[];

it("watches are a list in the settings, and three are offered at first run, all off", async () => {
  expect(json("app.json").contributes.settings["endue.ports.watches"]).toEqual({
    kind: "array",
    default: OFFERED,
    description: expect.any(String),
  });
  const window = await mount();
  expect(window.app.watches.list()).toEqual(OFFERED);
  view("watches");
  expect($("#watches").hidden).toBe(false);
  expect(switches().map((one) => [one.closest("li")?.textContent, one.checked])).toEqual([
    [expect.stringContaining("Open to the network"), false],
    [expect.stringContaining("Left behind for more than 30 minutes"), false],
    [expect.stringContaining("Left behind holding more than 500 MB"), false],
  ]);
  // Without a page nothing is watched, and the list says so.
  expect($("#watches").textContent).toContain("while its window is open");

  // A switch writes the whole list back, and so does a watch added from a row.
  switches()[0]?.click();
  await window.settle();
  expect(window.setting("watches")).toEqual([{ ...OFFERED[0], on: true }, ...OFFERED.slice(1)]);
  switches()[0]?.click();
  await window.settle();
  expect(window.setting("watches")).toEqual(OFFERED);

  window.app.select(window.app.state.rows.find(({ port }) => port === 8000)?.id ?? null);
  $("#watch-port").click();
  // 8000's server listens from a folder of no project.
  expect($("#watch-project").hidden).toBe(true);
  await window.settle();
  expect(window.setting("watches")).toEqual([...OFFERED, WATCH.port(8000)]);
  expect(switches().map(({ checked }) => checked)).toEqual([false, false, false, true]);

  // One the person added can go again; the offered ones stay.
  $$("#watches [data-remove]").at(-1)?.click();
  await window.settle();
  expect(window.setting("watches")).toEqual(OFFERED);
  expect($$("#watches [data-remove]")).toHaveLength(0);

  // A list someone changed by hand is taken as it is, and what is not a watch is left out.
  window.set("watches", [WATCH.port(3000), { kind: "port", port: "x" }, 7]);
  await window.settle();
  expect(window.app.watches.list()).toEqual([WATCH.port(3000)]);
  window.close();
});
