// @vitest-environment jsdom
// Settings, Market's states and rows: loading, a failed read apart from empty with Try again (CT-05),
// one primary per row and a danger Remove (CT-13), a row that says it is working, and search (CT-14).
import {
  BridgeClient,
  browserStub,
  type MarketListing,
  StubError,
  type StubHandlers,
} from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { mountMarket } from "./market";

const ENDUE = "https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json";
const ACME = "https://market.acme.test/index.json";

function listing(
  id: string,
  kind: MarketListing["entry"]["kind"],
  market: string,
  more: Partial<MarketListing> = {},
): MarketListing {
  return {
    market,
    verified: market === ENDUE,
    state: "available",
    added: [],
    entry: {
      id,
      kind,
      name: id.split(".")[1] ?? id,
      version: "1.0.0",
      publisher: market === ENDUE ? "Team endue" : "Acme",
      license: "CC0-1.0",
      url: `${id}.desk-app`,
      sha256: "0".repeat(64),
      size: 100,
    },
    ...more,
  };
}

const ENTRIES = () => [
  listing("market.week-ahead", "view", ENDUE),
  listing("acme.board", "view", ACME),
  listing("acme.tracker", "app", ACME),
  listing("market.pack", "pack", ENDUE, { state: "update", installed: "0.9.0" }),
];

function mount(handlers: StubHandlers) {
  const panel = mountMarket({ bridge: new BridgeClient(browserStub(handlers)), language: "en" });
  document.body.append(panel.el);
  return panel;
}
const rows = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>("[data-entry]")].map((e) => e.dataset.entry);
const button = (el: Element, label: string) =>
  [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label);

afterEach(() => {
  document.body.replaceChildren();
});

it("a_failed_read_says_why_apart_from_empty_and_try_again_reads_again", async () => {
  let fail = true;
  const panel = mount({
    "market.list": () => {
      if (fail) throw new StubError("offline", "The market index did not answer.");
      return { entries: ENTRIES(), problems: [] };
    },
  });
  expect(panel.el.textContent).toContain("Reading the markets…");
  await panel.ready;
  const alert = panel.el.querySelector("[role=alert]");
  expect(alert?.querySelector(".desk-error-title")?.textContent).toBe(
    "The markets could not be read",
  );
  expect(alert?.querySelector("pre")?.textContent).toContain("The market index did not answer.");
  expect(panel.el.textContent).not.toContain("The markets offer nothing yet.");
  fail = false;
  button(panel.el, "Try again")?.click();
  await expect.poll(() => rows(panel.el).length).toBe(4);
  panel.dispose();
});

it("search_narrows_the_rows_and_says_when_nothing_matches", async () => {
  const panel = mount({ "market.list": () => ({ entries: ENTRIES(), problems: [] }) });
  await panel.ready;
  const find = panel.el.querySelector<HTMLInputElement>("input[type=search]");
  if (!find) throw new Error("no search field");
  find.value = "acme";
  find.dispatchEvent(new Event("input"));
  expect(rows(panel.el)).toEqual(["acme.board", "acme.tracker"]);
  find.value = "zzz";
  find.dispatchEvent(new Event("input"));
  expect(panel.el.textContent).toContain('Nothing in the markets matches "zzz".');
  // An agent's install question shows its row whatever the search says.
  const install = panel.requestInstall({ kind: "view", id: "acme.board" });
  await expect.poll(() => panel.el.querySelector(".market-ask")).not.toBeNull();
  expect(rows(panel.el)).toEqual(["acme.board"]);
  panel.dispose();
  await expect(install).rejects.toThrow(/cancel/i);
});

it("remove_is_asked_with_a_danger_button_and_the_row_says_it_is_working", async () => {
  let release: () => void = () => {};
  const panel = mount({
    "market.list": () => ({ entries: ENTRIES(), problems: [] }),
    "app.remove": () => new Promise((resolve) => (release = () => resolve({}))),
  });
  await panel.ready;
  const pack = () =>
    panel.el.querySelector<HTMLElement>('[data-entry="market.pack"]') as HTMLElement;
  expect(pack().querySelectorAll(".btn-primary")).toHaveLength(1);
  button(pack(), "Remove")?.click();
  const yes = button(pack().querySelector("[role=alertdialog]") as Element, "Remove");
  expect(yes?.classList.contains("btn-danger")).toBe(true);
  yes?.click();
  expect(pack().textContent).toContain("Working…");
  await expect.poll(() => release !== undefined).toBe(true);
  release();
  await panel.idle();
  expect(pack().textContent).not.toContain("Working…");
  panel.dispose();
});
