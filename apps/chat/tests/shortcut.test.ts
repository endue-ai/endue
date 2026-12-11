// @vitest-environment jsdom
// Shortcut hints name this computer's keys: the catalogs write Mod+, a Mac shows ⌘, others Ctrl+.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { shortcut } from "../ui/say.js";
import { catalog } from "./english";
import { drawn, loadPage } from "./page";

beforeEach(() => loadPage(document));
afterEach(() => vi.unstubAllGlobals());

it("Mod is ⌘ on a Mac and Ctrl elsewhere", async () => {
  expect(shortcut("Mod+Enter to send", "MacIntel")).toBe("⌘Enter to send");
  expect(shortcut("Mod+Enter to send", "Win32")).toBe("Ctrl+Enter to send");
  expect(shortcut("Enter to send", "MacIntel")).toBe("Enter to send");
  vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel" });
  const { app, settle } = await drawn({ language: "ko", settings: { "enter-sends": false } });
  await app.openConversation("acme.slack/work@C1");
  await settle();
  const hint = document.querySelector("#main .composer .hint")?.textContent ?? "";
  expect(hint).toBe(catalog("ko")["composer.hintMod"].replace("Mod+", "⌘"));
  expect(hint).not.toContain("Mod");
});
