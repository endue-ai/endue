// @vitest-environment jsdom
// Shortcut hints name this computer's keys: the catalogs write Mod+, a Mac shows ⌘, others Ctrl+.
import { afterEach, expect, it, vi } from "vitest";
import { relabel, shortcut } from "../ui/dom.js";

afterEach(() => vi.unstubAllGlobals());

it("Mod is ⌘ on a Mac and Ctrl elsewhere", () => {
  expect(shortcut("Choose a model (Mod+L)", "MacIntel")).toBe("Choose a model (⌘L)");
  expect(shortcut("Choose a model (Mod+L)", "Linux x86_64")).toBe("Choose a model (Ctrl+L)");
  const button = document.createElement("button");
  vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel" });
  relabel(button, "채팅 설정 (Mod+.)");
  expect(button.getAttribute("title")).toBe("채팅 설정 (⌘.)");
  expect(button.getAttribute("aria-label")).toBe("채팅 설정 (⌘.)");
  vi.stubGlobal("navigator", { ...navigator, platform: "Win32" });
  relabel(button, "채팅 설정 (Mod+.)");
  expect(button.getAttribute("title")).toBe("채팅 설정 (Ctrl+.)");
});
