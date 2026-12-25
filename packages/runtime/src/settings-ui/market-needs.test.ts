// @vitest-environment jsdom
// Settings, Market on a desk older than an entry's engines.desk (#1940, ADR 0910): the row says the
// endue version it needs in place of Install or Update, in the person's language, and an agent's
// install request for it fails with that version.
import { BridgeClient, browserStub, type MarketListing } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import type { SettingsLanguage } from "./copy";
import { mountMarket } from "./market";
import { statusText } from "./market-row";

const ENDUE = "https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json";

function listing(id: string, more: Partial<MarketListing> = {}): MarketListing {
  return {
    market: ENDUE,
    verified: true,
    state: "available",
    added: [],
    entry: {
      id,
      kind: "app",
      name: id.split(".")[1] ?? id,
      version: "1.1.0",
      publisher: "Team endue",
      license: "CC0-1.0",
      url: `${id}.desk-app`,
      sha256: "0".repeat(64),
      size: 100,
    },
    ...more,
  };
}

const ENTRIES = () => [
  listing("market.clock", { needs: "0.7.0" }),
  listing("market.board", { state: "update", installed: "1.0.0", needs: "0.7.0" }),
  listing("market.notes"),
];

function mount(language: SettingsLanguage = "en") {
  const handlers = { "market.list": () => ({ entries: ENTRIES(), problems: [] }) };
  const panel = mountMarket({ bridge: new BridgeClient(browserStub(handlers)), language });
  document.body.append(panel.el);
  return panel;
}
const row = (el: HTMLElement, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-entry="${id}"]`);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};
const labels = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>("button:not(.market-name)")].map((b) => b.textContent);

afterEach(() => {
  document.body.replaceChildren();
});

it("a_row_that_needs_a_later_endue_says_which_and_offers_no_install_or_update", async () => {
  const panel = mount();
  await panel.ready;
  const clock = row(panel.el, "market.clock");
  expect(clock.textContent).toContain("1.1.0 · Needs endue 0.7.0 or later");
  expect(labels(clock)).toEqual([]);
  const board = row(panel.el, "market.board");
  expect(board.textContent).toContain("Installed 1.0.0 · Needs endue 0.7.0 or later");
  expect(board.textContent).not.toContain("→");
  expect(labels(board)).toEqual(["Remove"]);
  expect(labels(row(panel.el, "market.notes"))).toEqual(["Install"]);
  panel.dispose();
});

it("says_the_version_in_the_persons_language", () => {
  const clock = listing("market.clock", { needs: "0.7.0" });
  expect(statusText(clock, false, "ko")).toBe("1.1.0 · endue 0.7.0 이상 필요");
  for (const language of ["ja", "zh", "fr", "de"] as const)
    expect(statusText(clock, false, language)).toContain("0.7.0");
});

it("an_agents_install_request_for_it_fails_naming_the_version", async () => {
  const panel = mount();
  await panel.ready;
  await expect(panel.requestInstall({ kind: "app", id: "market.clock" })).rejects.toThrow(
    "market.clock needs endue 0.7.0 or later",
  );
  expect(panel.el.querySelector(".market-ask")).toBeNull();
  panel.dispose();
});
