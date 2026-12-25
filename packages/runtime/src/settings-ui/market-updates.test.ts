// @vitest-environment jsdom
// An installed market app's Updates choice in its detail (ADR 0914): automatically, ask first or
// keep this version, as the listing says; a change calls app.set_updates through `set`. Official
// apps and apps not installed have none.
import { LANGUAGES, type MarketListing } from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { updatesPart } from "./market-updates";
import { say } from "./market-words";

function listing(given: Partial<MarketListing> = {}): MarketListing {
  return {
    market: "https://apps.market.test/index.json",
    entry: { id: "test.clock", kind: "app", name: "Clock", version: "1.1.0" },
    verified: true,
    signer: "market",
    state: "installed",
    installed: "1.1.0",
    updates: "automatic",
    added: [],
    ...given,
  } as MarketListing;
}

it("shows the listing's choice and sets another", () => {
  const chosen: string[] = [];
  const part = updatesPart(listing({ updates: "ask" }), "en", (u) => void chosen.push(u));
  if (!part) throw new Error("no part");
  document.body.replaceChildren(part);
  const select = part.querySelector("select");
  if (!select) throw new Error("no select");
  expect(select.classList.contains("input")).toBe(true);
  expect(select.value).toBe("ask");
  expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
    ["automatic", "Automatically"],
    ["ask", "Ask first"],
    ["pinned", "Keep this version"],
  ]);
  expect(select.getAttribute("aria-label")).toBe("Updates");
  select.value = "pinned";
  select.dispatchEvent(new Event("change"));
  expect(chosen).toEqual(["pinned"]);
});

it("is absent for an official app and an app not installed", () => {
  const none = () => {};
  expect(updatesPart(listing({ updates: undefined, signer: "release" }), "en", none)).toBeNull();
  expect(
    updatesPart(
      listing({ updates: undefined, state: "available", installed: undefined }),
      "en",
      none,
    ),
  ).toBeNull();
});

it("has its words in every language", () => {
  for (const language of LANGUAGES) {
    for (const key of ["updates", "updatesAutomatic", "updatesAsk", "updatesPinned"] as const) {
      expect(say(language, key)).not.toBe(`market.${key}`);
    }
  }
  expect(say("ko", "updatesPinned")).toBe("이 버전 유지");
});
