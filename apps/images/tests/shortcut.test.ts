// @vitest-environment jsdom
// Shortcut hints name this computer's keys: the catalogs write Mod+, a Mac shows ⌘, others Ctrl+.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { bindWords, fillWords, shortcut } from "../ui/words.js";

const catalog = JSON.parse(
  readFileSync(join(import.meta.dirname, "../messages/ko.json"), "utf8"),
) as Record<string, string>;
afterEach(() => vi.unstubAllGlobals());

it("Mod is ⌘ on a Mac and Ctrl elsewhere", () => {
  expect(shortcut("Zoom in (Mod+=)", "MacIntel")).toBe("Zoom in (⌘=)");
  expect(shortcut("Zoom in (Mod+=)", "Linux x86_64")).toBe("Zoom in (Ctrl+=)");
  bindWords({ t: (id) => catalog[id] ?? id, language: () => "ko", onChange: () => () => {} });
  document.body.innerHTML = `<button data-tip="zoomIn.tip"></button><p data-t="hint"></p>`;
  const platforms: Array<[string, string]> = [
    ["MacIntel", "⌘"],
    ["Win32", "Ctrl+"],
  ];
  for (const [platform, mod] of platforms) {
    vi.stubGlobal("navigator", { ...navigator, platform });
    fillWords(document);
    expect(document.querySelector("button")?.getAttribute("title")).toBe(
      catalog["zoomIn.tip"]?.replaceAll("Mod+", mod),
    );
    expect(document.querySelector("p")?.textContent).not.toContain("Mod");
  }
});
