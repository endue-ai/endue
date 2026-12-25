// @vitest-environment jsdom
// A sub-agent's moon is its face, carried round her upright; Dysnomia still turns to the orb.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./draw", async (original) => ({
  ...(await original<typeof import("./draw")>()),
  paint: () => {},
  paintMoon: () => {},
}));
vi.mock("./cloud", async (original) => ({
  ...(await original<typeof import("./cloud")>()),
  paintCloud: () => {},
}));
vi.mock("./stars", () => ({ paintStars: () => {} }));
const { createScene } = await import("./scene");
const { Voice } = await import("./voice");

const SILENT = [0, 0, 0, 0, 0, 0, 0, 0, 0];

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => vi.restoreAllMocks());

function scene() {
  const s = createScene("idle", 0);
  const voice = new Voice();
  const made: string[] = [];
  const moon = (id: string, look = "claude") => ({
    id,
    look,
    face: () => {
      made.push(id);
      const face = document.createElement("span");
      face.className = "eris-face";
      face.dataset.face = look;
      return face;
    },
  });
  const frame = (now: number, moons: ReturnType<typeof moon>[]) =>
    s.update(
      "idle",
      "balanced",
      voice.update(now, { user: SILENT, eris: SILENT }, false, "none"),
      now,
      false,
      moons,
    );
  const faces = () => [...s.body.querySelectorAll<HTMLElement>(".eris-moon-box[data-helper]")];
  return { s, made, moon, frame, faces };
}

describe("her sub-agents' moons", () => {
  it("are one face each, made once, upright as they orbit, and gone with their work", () => {
    const { s, made, moon, frame, faces } = scene();
    for (let now = 0; now < 2000; now += 100) frame(now, [moon("a"), moon("b", "codex")]);
    expect(made).toEqual(["a", "b"]);
    expect(faces().map((box) => box.dataset.helper)).toEqual(["a", "b"]);
    for (const box of faces()) {
      expect(box.getAttribute("aria-hidden")).toBe("true");
      expect(box.querySelector(".eris-face")).not.toBeNull();
      expect(box.style.transform).toMatch(/^translate\(-50%, -50%\) scale\([\d.]+\)$/);
    }
    // Dysnomia keeps her canvas and her turn.
    const dysnomia = s.body.querySelector<HTMLElement>(".eris-moon-box:not([data-helper])");
    expect(dysnomia?.querySelector("canvas")).not.toBeNull();
    expect(dysnomia?.style.transform).toContain("rotate(");
    frame(2100, [moon("b", "codex")]);
    expect(faces().map((box) => box.dataset.helper)).toEqual(["b"]);
    frame(2200, []);
    expect(faces()).toEqual([]);
  });

  it("is made again when its face changes, as when its picture comes", () => {
    const { made, moon, frame, faces } = scene();
    frame(0, [moon("a", "initial")]);
    frame(100, [moon("a", "initial")]);
    frame(200, [moon("a", "picture")]);
    expect(made).toEqual(["a", "a"]);
    expect(faces().map((box) => box.dataset.look)).toEqual(["picture"]);
  });
});
