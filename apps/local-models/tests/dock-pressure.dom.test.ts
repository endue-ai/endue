// @vitest-environment jsdom
// Memory pressure in the dock: at warning or above a sentence says memory is short, the memory bar
// takes the warning token and the pressure word stands beside it; at normal pressure neither is there.
import "./english";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type MountedDock, mountDock, OLLAMA_KEY, sysctlAt } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const sysctl = readFileSync(join(import.meta.dirname, "fixtures/live/sysctl.txt"), "utf8");
const css = readFileSync(join(import.meta.dirname, "../ui/style-dock.css"), "utf8");

async function at(level: 1 | 2 | 4) {
  mounted = await mountDock({
    servers: ["ollama"],
    machine: { outputs: { "/usr/sbin/sysctl": sysctlAt(level, sysctl) } },
  });
  await mounted.begin();
  const row = mounted.row(OLLAMA_KEY);
  if (!row) throw new Error("no row");
  return row;
}

describe("memory pressure in the dock", () => {
  it("at warning pressure the row says so and the bar takes the caution colour with its word", async () => {
    // The warning token colours the memory bar of a row that is short, and its pressure word.
    expect(css).toMatch(
      /\.lm-dock-row\[data-short\] \.lm-dock-memory \.lm-dock-fill \{\s*background: var\(--desk-warning\);/,
    );
    for (const level of [2, 4] as const) {
      const row = await at(level);
      expect(row.hasAttribute("data-short")).toBe(true);
      const short = row.querySelector<HTMLElement>(".lm-dock-short");
      expect(short?.hidden).toBe(false);
      expect(short?.textContent).toBe("Memory is short while Qwen3 8B is loaded.");
      expect(row.querySelector(".lm-dock-pressure")?.textContent).toBe(
        level === 2 ? "Warning" : "Critical",
      );
      await mounted?.close();
      mounted = undefined;
    }
    const calm = await at(1);
    expect(calm.hasAttribute("data-short")).toBe(false);
    expect(calm.querySelector<HTMLElement>(".lm-dock-short")?.hidden).toBe(true);
    expect(calm.querySelector(".lm-dock-pressure")?.textContent).toBe("Normal");
  });
});
