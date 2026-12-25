// @vitest-environment jsdom
// The desk's edges (ADR 0816, ADR 0841): the shell's root says how the edges show what they hold,
// and follows the setting. Five places stay and Eris holds the rest unless the person says
// otherwise (issue 1808); each thing in one place and every way there are the other two.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { EDGE_CHOICES, EDGES, edgesOf, erisEdge, mountEdges, oneEdge } from "./edges";

describe("the desk's edges", () => {
  it("keep five places with Eris holding the rest by default, and the older ways when the person says", () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    expect(CORE_SETTINGS[EDGES]?.default).toBe("eris");
    expect(edgesOf(settings)).toBe("eris");
    expect(erisEdge(settings)).toBe(true);
    expect(oneEdge(settings)).toBe(false);
    const root = document.createElement("div");
    const off = mountEdges(root, settings);
    expect(root.dataset.edges).toBe("eris");
    settings.set(EDGES, "one");
    expect(root.dataset.edges).toBe("one");
    expect([oneEdge(settings), erisEdge(settings)]).toEqual([true, false]);
    settings.set(EDGES, "all");
    expect(root.dataset.edges).toBe("all");
    expect([oneEdge(settings), erisEdge(settings)]).toEqual([false, false]);
    // A value that is no choice is the default's.
    settings.set(EDGES, "sideways");
    expect(root.dataset.edges).toBe("eris");
    off();
    expect(root.dataset.edges).toBeUndefined();
  });

  it("offers the default first, then the two older ways", () => {
    expect(EDGE_CHOICES).toEqual(["eris", "one", "all"]);
    expect(CORE_SETTINGS[EDGES]?.choices).toEqual(["eris", "one", "all"]);
  });

  it("a desk whose settings cannot be read draws as one with no value does", () => {
    for (const none of [undefined, {} as never, { get: () => undefined } as never]) {
      expect(edgesOf(none)).toBe("eris");
      expect(erisEdge(none)).toBe(true);
      expect(oneEdge(none)).toBe(false);
    }
  });

  it("with eris the stylesheet sends the rail, her task button, the run chips, the profile chip and the bell aside", () => {
    const css = readFileSync(join(import.meta.dirname, "edges.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    /** The selectors of every rule that hides what it names. */
    const hidden = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /display:\s*none/.test(body ?? ""))
      .flatMap(([, selectors]) => (selectors ?? "").split(",").map((x) => x.trim()));
    const eris = (part: string) => `.shell[data-edges="eris"] ${part}`;
    for (const part of [
      ".rail",
      ".rail-popover-slot",
      ".task-dock",
      ".running",
      ".modes-row",
      ".desk-notify-bell",
    ])
      expect(hidden).toContain(eris(part));
    // The seat shows with eris only.
    expect(hidden).toContain('.shell:not([data-edges="eris"]) .eris-seat');
    // The launcher at the bottom left steps aside with `one` alone.
    expect(hidden).toContain('.shell[data-edges="one"] .account-bar .launcher-button');
    expect(hidden).not.toContain(eris(".account-bar .launcher-button"));
  });
});
