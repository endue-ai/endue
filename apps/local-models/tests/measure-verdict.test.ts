// @vitest-environment jsdom
// What a file says of its memory: measured, with the estimate beside it; estimated; and estimated
// with the correction this computer's measurements give, in the library and in Discover.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { fitOf } from "../ui/memory.js";
import { hubModelView } from "../ui/view-hub-model.js";
import { libraryView } from "../ui/view-library.js";
import { GB, GIB, type Measuring, mountMeasure, QWEN, sysctl } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  await mounted?.close();
  mounted = undefined;
});

const KIB = 1024 ** 2; // a GiB in ps' KiB
const OTHER = { name: "Other 4B", size: 2.6 * GB };

/** The Memory cell of a file's row in the library. */
function cell(mount: Measuring, name: string) {
  const { el } = libraryView(mount.app as never);
  document.body.replaceChildren(el);
  const row = [...el.querySelectorAll("tbody tr")].find((tr) => tr.textContent?.includes(name));
  const found = row?.querySelector<HTMLElement>(".lm-verdict");
  if (!found) throw new Error(`no verdict of ${name}`);
  return { text: found.textContent ?? "", fit: found.querySelector<HTMLElement>(".lm-fit-chip") };
}

describe("a file's verdict", () => {
  it("a measured file says Measured, and its fit word comes from its peak", async () => {
    // 2.5 GB of weights are estimated to fit 6 GiB of shared memory; the 5.2 GiB they took do not.
    mounted = await mountMeasure({ memory: 6 * GIB, llama: { rss: Math.round(5.2 * KIB) } });
    const { app } = mounted;
    const estimate = app.local.fitFor(mounted.file(), mounted.config()).need;
    expect(fitOf(estimate, app.S.get().memory)).not.toBe("too-big");
    expect(fitOf(5.2 * GIB, app.S.get().memory)).toBe("partial");

    const before = cell(mounted, QWEN.name);
    expect(before.text).toContain("Estimated");
    expect(before.text).not.toContain("Measured");
    expect(before.fit?.dataset.fit).toBe(fitOf(estimate, app.S.get().memory));

    await mounted.run();
    const after = cell(mounted, QWEN.name);
    expect(after.text).toContain("Measured");
    expect(after.text).toContain("44.6 tokens/s");
    expect(after.text).toContain("5.2 GB");
    expect(after.fit?.dataset.fit).toBe("partial");
    // The estimate beside it, and how far off it was.
    const percent = Math.round(((5.2 * GIB) / estimate - 1) * 100);
    expect(after.text).toContain(`Estimated ${(estimate / GIB).toFixed(1)} GB`);
    expect(after.text).toContain(`+${percent}%`);
  });

  it("an estimate is corrected once three measurements are here, and says so", async () => {
    const llama = { rss: 4 * KIB };
    const mount = await mountMeasure({ files: [QWEN, OTHER], llama });
    mounted = mount;
    const { app, bridge, measure } = mount;
    const file = mounted.file(OTHER.name);
    const { need } = app.local.fitFor(file, mounted.config({}, OTHER.name));
    const said = () => cell(mount, OTHER.name).text;
    const estimate = () => measure.verdict(file).estimate;
    const run = async (ctx: number, rss: number) => {
      mount.hooks.rss = rss;
      const record = await mount.run(mount.config({ ctx }));
      return (record.memory.peakBytes ?? 0) / record.estimateBytes;
    };

    expect(estimate()).toBe(need);
    expect(said()).toContain("Estimated");
    expect(said()).not.toContain("corrected");

    const errors = [await run(2048, 4 * KIB), await run(4096, 6 * KIB)];
    expect(estimate()).toBe(need);
    expect(said()).not.toContain("corrected");

    // Memory that runs short is no measurement.
    bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(1);
    mounted.hooks.onChat = () => {
      bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(4);
    };
    const stopped = await mounted.run(mounted.config({ ctx: 16384 }));
    expect(stopped.outcome).toBe("stopped");
    expect(estimate()).toBe(need);
    mounted.hooks.onChat = undefined;
    bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(1);

    errors.push(await run(8192, 5 * KIB));
    const [, median = 0] = errors.sort((a, b) => a - b);
    expect(median).toBeGreaterThan(1);
    expect(estimate()).toBeCloseTo(need * median, 0);
    expect(said()).toContain("Estimated, corrected by 3 measurements here");
  });

  it("Discover suggests the quantisation that fits by the corrected estimate", async () => {
    mounted = await mountMeasure({ llama: { rss: 5 * KIB } });
    const { app } = mounted;
    const details = {
      repo: { id: "org/model-GGUF", author: "org", downloads: 1, likes: 1, tags: [] },
      quants: [
        { quant: "Q4_K_M", size: 8 * GB, files: ["m-Q4_K_M.gguf"], parts: 1 },
        { quant: "Q6_K", size: 11 * GB, files: ["m-Q6_K.gguf"], parts: 1 },
        { quant: "Q8_0", size: 14 * GB, files: ["m-Q8_0.gguf"], parts: 1 },
      ],
      projectors: [],
    };
    const view = () => hubModelView(app as never, details as never, "");
    const suggested = () => view().querySelector("tr[data-best] .desk-badge")?.textContent;
    const fits = (quant: string) =>
      [...view().querySelectorAll("tbody tr")]
        .find((tr) => tr.textContent?.includes(quant))
        ?.querySelector<HTMLElement>(".lm-fit-chip")?.dataset.fit;

    expect(suggested()).toBe("Q8_0");
    expect(fits("Q8_0")).toBe("fits");
    for (const ctx of [2048, 4096, 8192]) await mounted.run(mounted.config({ ctx }));
    expect(mounted.measure.correction()).toMatchObject({ count: 3 });
    expect(mounted.measure.correction().factor).toBeGreaterThan(1.2);
    expect(suggested()).toBe("Q4_K_M");
    expect(fits("Q8_0")).not.toBe("fits");
  });
});
