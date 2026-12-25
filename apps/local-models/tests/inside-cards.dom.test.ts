// @vitest-environment jsdom
// Every part is in the parts list in the scene's order: focus lights it, Enter or a click opens its
// card (its name, what it does, its tensors, its bytes and share of the file). The flat diagram has
// the same parts and the same cards.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { createInside } from "../ui/inside/view.js";
import { words } from "./english";
import { capsFor, frameQueue, mountWith } from "./inside-harness.js";
import type { Mounted } from "./live-harness.js";

const page = { hidden: () => false, onChange: () => () => {} };
let mounted: Mounted | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  await mounted?.close();
  mounted = undefined;
});

async function shown(mode: "gl" | "flat") {
  if (!mounted) mounted = await mountWith(["mixed"]);
  const { app, clock } = mounted;
  const frames = frameQueue();
  const inside = createInside(app, { caps: capsFor(mode).caps, clock, frame: frames.frame, page });
  document.body.replaceChildren(inside.el);
  await inside.open();
  frames.run();
  const scene = inside.scene;
  if (!scene) throw new Error("no scene");
  const buttons = [...inside.el.querySelectorAll<HTMLButtonElement>(".lm-in-parts button")];
  const card = () => inside.el.querySelector<HTMLElement>(".lm-in-card");
  return { inside, scene, buttons, card, frames };
}

describe("the parts and their cards", () => {
  it("every part is reached from the parts list by keyboard and opens the card a click opens", async () => {
    const { scene, buttons, card, frames } = await shown("gl");
    expect(buttons.map((b) => b.dataset.part)).toEqual(scene.parts.map((p) => p.id));
    for (const b of buttons) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.tabIndex).toBe(0);
      expect(b.disabled).toBe(false);
    }
    for (const [i, b] of buttons.entries()) {
      b.focus();
      expect(document.activeElement).toBe(b);
      expect(b.hasAttribute("data-active")).toBe(true);
      expect(buttons.filter((x) => x.hasAttribute("data-active"))).toHaveLength(1);
      // The light asks for one frame to draw it.
      expect(frames.waiting).toBe(1);
      frames.run();
      if (i > 12) break;
    }
    const ffn = scene.parts.find((p) => p.kind === "ffn" && p.block === 2);
    const button = buttons.find((b) => b.dataset.part === ffn?.id);
    if (!ffn || !button) throw new Error("no feed-forward part");
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const byKey = card()?.outerHTML;
    expect(card()?.querySelector("h3")?.textContent).toBe("Block 3: feed-forward");
    expect(card()?.textContent).toContain(String(words["inside.what.ffn"]));
    const rows = [...(card()?.querySelectorAll("tbody tr") ?? [])].map((r) => r.textContent);
    // The title names the block; each tensor's name without its "blk.2." prefix, its full name on hover.
    expect(rows).toEqual(
      ffn.tensors.map(
        (t) =>
          `${t.name.slice("blk.2.".length)}[${t.shape.map((n) => n.toLocaleString("en")).join(" × ")}]${t.type}`,
      ),
    );
    expect(
      [...(card()?.querySelectorAll("tbody th") ?? [])].map((th) => th.getAttribute("title")),
    ).toEqual(ffn.tensors.map((t) => t.name));
    expect(card()?.querySelector(".lm-in-card-bytes")?.textContent).toMatch(
      /^[\d.]+ (KB|MB), [\d.]+% of the file$/,
    );
    card()?.querySelector("button")?.click();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(button);
    button.click();
    expect(card()?.outerHTML).toBe(byKey);
  });

  it("the flat diagram has the same parts and cards", async () => {
    const three = await shown("gl");
    const cards = new Map<string, string>();
    for (const b of three.buttons) {
      b.click();
      cards.set(String(b.dataset.part), String(three.card()?.textContent));
    }
    three.inside.close();
    const flat = await shown("flat");
    expect(flat.inside.stage?.mode).toBe("flat");
    const shapes = [...flat.inside.el.querySelectorAll<SVGGElement>("svg.lm-in-flat [data-part]")];
    expect(shapes.map((s) => s.dataset.part ?? s.getAttribute("data-part"))).toEqual(
      three.scene.parts.map((p) => p.id),
    );
    for (const shape of shapes) {
      shape.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(flat.card()?.textContent).toBe(cards.get(String(shape.getAttribute("data-part"))));
    }
    for (const b of flat.buttons) {
      b.click();
      expect(flat.card()?.textContent).toBe(cards.get(String(b.dataset.part)));
    }
  });
});
