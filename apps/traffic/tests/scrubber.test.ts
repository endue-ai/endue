// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MINUTE, placeOf } from "../ui/journal-lines.js";
import { SPAN } from "../ui/scrubber.js";
import { HEAD, macos } from "./fixtures";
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
const minuteNow = (window: Window) => Math.floor(window.clock.now() / MINUTE) * MINUTE;

/** Three minutes of the journal, each with other destinations, and the window a minute on. */
async function journaled() {
  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) } });
  await window.settle();
  const first = minuteNow(window);
  for (const look of [macos.looks[1], `${HEAD}\n`]) {
    await window.pass(MINUTE, 2_000);
    window.computer.connections = look ?? "";
  }
  await window.pass(2 * MINUTE, 2_000);
  return { window, first };
}

function scrubTo(window: Window, minute: number) {
  const range = $<HTMLInputElement>("#scrub");
  range.value = String(SPAN - (minuteNow(window) - minute) / MINUTE);
  range.dispatchEvent(new Event("input"));
}

it("at minute M it shows exactly the journal's entries for M", async () => {
  const { window, first } = await journaled();
  for (let minute = first; minute < minuteNow(window); minute += MINUTE) {
    scrubTo(window, minute);
    await window.settle();
    const expected = [
      ...new Set(
        window.app.lines(minute, minute + MINUTE).map((line) => placeOf(line.owner, line.address)),
      ),
    ].sort();
    expect(window.stage.view.state.at).toBe(minute);
    expect(listed()).toEqual(expected);
    expect(drawn(window)).toEqual(expected);
  }
  // The first minute had four, the second five with make's, the last ones none.
  scrubTo(window, first);
  expect(listed()).toHaveLength(4);
  scrubTo(window, first + MINUTE);
  expect(listed()).toHaveLength(5);
  scrubTo(window, first + 3 * MINUTE);
  expect(listed()).toHaveLength(0);
  expect($("#scrub-said").textContent).toMatch(/^Showing /);
  window.close();
});

it("play advances on the injected clock and stops at now", async () => {
  for (const speed of [1, 60]) {
    const { window, first } = await journaled();
    const end = minuteNow(window);
    $(`[data-speed="${speed}"]`).click();
    scrubTo(window, first);
    await window.settle();
    $("#play").click();
    expect($("#play").getAttribute("aria-pressed")).toBe("true");
    const each = MINUTE / speed;
    for (let minute = first + MINUTE; minute < end; minute += MINUTE) {
      await window.pass(each - 10, Math.min(each, 1_000));
      expect(window.stage.view.state.at).toBe(minute - MINUTE);
      await window.pass(10, 10);
      expect(window.stage.view.state.at).toBe(minute);
    }
    await window.pass(each, Math.min(each, 1_000));
    expect(window.stage.view.state.at).toBeNull();
    expect($("#play").getAttribute("aria-pressed")).toBe("false");
    expect($("#scrub-said").textContent).toBe("Live");
    window.close();
  }
});
