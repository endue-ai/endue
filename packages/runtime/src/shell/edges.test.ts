// @vitest-environment jsdom
// Each thing in one place on the desk's edges (ADR 0816): the shell's root says how the edges show
// what they hold, and follows the setting.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { EDGES, edgesOf, mountEdges, oneEdge } from "./edges";

describe("the desk's edges", () => {
  it("keep each thing in one place by default, and every way there when the person says", () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    expect(edgesOf(settings)).toBe("one");
    expect(edgesOf(undefined)).toBe("one");
    const root = document.createElement("div");
    const off = mountEdges(root, settings);
    expect(root.dataset.edges).toBe("one");
    settings.set(EDGES, "all");
    expect(root.dataset.edges).toBe("all");
    expect(oneEdge(settings)).toBe(false);
    settings.set(EDGES, "sideways");
    expect(root.dataset.edges).toBe("one");
    off();
    expect(root.dataset.edges).toBeUndefined();
  });
});
