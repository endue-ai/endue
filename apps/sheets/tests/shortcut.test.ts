// @vitest-environment jsdom
// Shortcut hints name this computer's keys: the catalogs write Mod+, a Mac shows ⌘, others Ctrl+.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { fill, shortcut } from "../ui/say.js";

const catalog = JSON.parse(
  readFileSync(join(import.meta.dirname, "../messages/ko.json"), "utf8"),
) as Record<string, string>;
const t = (id: string) => catalog[id] ?? id;
afterEach(() => vi.unstubAllGlobals());

it("Mod is ⌘ on a Mac and Ctrl elsewhere", () => {
  expect(shortcut("Redo (Mod+Shift+Z)", "MacIntel")).toBe("Redo (⇧⌘Z)");
  expect(shortcut("Redo (Mod+Shift+Z)", "Win32")).toBe("Redo (Ctrl+Shift+Z)");
  document.body.innerHTML = `<button id="undo" data-title="history.undoTitle"></button><button id="redo" data-title="history.redoTitle"></button>`;
  vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel" });
  fill(document, t);
  expect(document.getElementById("undo")?.getAttribute("title")).toBe(
    catalog["history.undoTitle"]?.replace("Mod+", "⌘"),
  );
  expect(document.getElementById("redo")?.getAttribute("title")).toBe(
    catalog["history.redoTitle"]?.replace("Mod+Shift+", "⇧⌘"),
  );
  vi.stubGlobal("navigator", { ...navigator, platform: "Win32" });
  fill(document, t);
  expect(document.getElementById("undo")?.getAttribute("title")).toBe(
    catalog["history.undoTitle"]?.replace("Mod+", "Ctrl+"),
  );
});
