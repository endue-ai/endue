// @vitest-environment jsdom
// Under the view, in every drawing mode and every language, the caption says what the view is and
// what it is not; the legend says the scale.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { createInside } from "../ui/inside/view.js";
import { useLanguage } from "./english";
import { capsFor, frameQueue, mountWith } from "./inside-harness.js";
import { catalog, type Mounted } from "./live-harness.js";

const page = { hidden: () => false, onChange: () => () => {} };
let mounted: Mounted | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  await useLanguage("en");
  await mounted?.close();
});

describe("the caption", () => {
  it("the caption is there in every mode, in en and ko", async () => {
    mounted = await mountWith(["small"]);
    const { app, clock } = mounted;
    for (const language of ["en", "ko"]) {
      await useLanguage(language);
      const words = catalog(language);
      for (const mode of ["gpu", "gl", "flat"] as const) {
        const { caps, gpu, gl } = capsFor(mode);
        const frames = frameQueue();
        const inside = createInside(app, { caps, clock, frame: frames.frame, page });
        document.body.replaceChildren(inside.el);
        await inside.open();
        frames.run();
        expect(inside.stage?.mode).toBe(mode);
        const caption = inside.el.querySelector(".lm-in-view > .lm-in-caption");
        expect(caption?.textContent).toBe(words["inside.caption"]);
        // It is under the view, after the drawing and its legend.
        expect(caption?.previousElementSibling?.classList.contains("lm-in-legend")).toBe(true);
        expect(inside.el.querySelector(".lm-in-scale")?.textContent).toBe(words["inside.scale"]);
        if (mode === "gpu") expect(gpu.draws.length).toBeGreaterThan(0);
        if (mode === "gl") expect(gl.draws().length).toBeGreaterThan(0);
        if (mode === "flat") expect(inside.el.querySelector("svg.lm-in-flat")).not.toBeNull();
        inside.close();
      }
    }
    expect(catalog("en")["inside.caption"]).toBe(
      "Structure and sizes are read from the model file. Motion follows token timing. This does not show the model's activations.",
    );
  });
});
