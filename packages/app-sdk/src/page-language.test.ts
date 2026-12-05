// @vitest-environment jsdom
// The page says the desk's language (DS-25): `<html lang>` at start and on each change, which screen
// readers and @endue-ai/ui's own words read.
import { expect, it } from "vitest";
import { defineUiApp } from "./sdk";
import { createTestHost } from "./testing";

it("html_lang_follows_the_desk_language", async () => {
  const host = createTestHost({ appId: "example.lang", language: "ko" });
  const ctx = await defineUiApp({ mount: () => undefined }, host.transport);
  expect(document.documentElement.lang).toBe("ko");
  host.language("en");
  await host.settle();
  await ctx.messages.ready;
  expect(document.documentElement.lang).toBe("en");
});
