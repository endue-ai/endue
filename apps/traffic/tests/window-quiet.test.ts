// @vitest-environment jsdom
import { expect, it } from "vitest";
import { projectionOf } from "../ui/geo.js";
import { MINUTE } from "../ui/journal-lines.js";
import { graphicsFor } from "./graphics";
import { $, computer, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

it("with the window open and a database in place no net call is made", async () => {
  const disk = createDisk();
  const { graphics } = graphicsFor("flat");
  const fetched: unknown[] = [];
  const window = await mount({
    ...{ disk, store: { places: inUse(disk) }, computer: computer(), graphics },
    web: (params: unknown) => fetched.push(params),
  });
  await window.stage.globe.ready;
  for (let minute = 0; minute < 10; minute += 1) {
    await window.pass(MINUTE, 5_000);
    await window.drawFrames(3);
    if (minute === 3) {
      // Scrub to the oldest minute and back.
      const scrub = $<HTMLInputElement>("#scrub");
      scrub.value = "0";
      scrub.dispatchEvent(new Event("input"));
      await window.settle();
      scrub.value = scrub.max;
      scrub.dispatchEvent(new Event("input"));
    }
    if (minute === 6) {
      // A pick on the globe, at Tokyo.
      const [x, y] = projectionOf("flat", window.stage.globe.look, 640, 480).point(139.69, 35.69);
      for (const type of ["pointerdown", "pointerup"])
        $("#globe-box").dispatchEvent(
          new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }
  }
  expect(window.samples().length).toBeGreaterThan(100);
  expect(window.stage.globe.stats().frames).toBeGreaterThan(0);
  expect(window.calls.filter((method) => method.startsWith("net."))).toEqual([]);
  expect(fetched).toEqual([]);
  window.close();
});
