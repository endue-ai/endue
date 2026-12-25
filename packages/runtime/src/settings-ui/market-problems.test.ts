// @vitest-environment jsdom
// Settings › Market shows what the markets reported (#1955, ADR 0915): market.list's problems, each
// market's host and what it said, above the list, and when the list is empty too. A market whose
// list is dated ahead of the computer's clock says so there.
import type { MarketProblem } from "@endue-ai/bridge";
import { afterEach, expect, it } from "vitest";
import { ACME, listing, mountWith } from "./market-fixtures";
import { problemsPart } from "./market-problems";

const AHEAD: MarketProblem = {
  market: ACME,
  message:
    "its index is signed at 2027-01-03T00:00:00Z, more than a day ahead of this computer's clock (2027-01-01T00:00:00Z): check this computer's date and time; the copy read before serves meanwhile",
};
const AWAY: MarketProblem = {
  market: "https://apps.other.test/index.json",
  message: "Cannot reach apps.other.test",
};

afterEach(() => {
  document.body.replaceChildren();
});

function listed(problems: MarketProblem[], entries = [listing("acme.clock", "app", ACME)]) {
  return {
    "market.list": () => ({
      entries: structuredClone(entries),
      problems: structuredClone(problems),
    }),
  };
}

it("shows each market's host and what it said above the list", async () => {
  const { panel } = mountWith([], listed([AHEAD, AWAY]));
  await panel.ready;
  const part = panel.el.querySelector<HTMLElement>(".market-problems");
  expect(part?.getAttribute("role")).toBe("status");
  expect(part?.querySelector(".market-problems-title")?.textContent).toBe(
    "Some markets had problems",
  );
  const lines = [...(part?.querySelectorAll("li") ?? [])].map((li) => li.textContent);
  expect(lines).toEqual([
    `market.acme.test: ${AHEAD.message}`,
    "apps.other.test: Cannot reach apps.other.test",
  ]);
  // Above the groups of the list.
  const group = panel.el.querySelector(".settings-group");
  expect(
    part && group && part.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("shows them when the list is empty too", async () => {
  const { panel } = mountWith([], listed([AHEAD], []));
  await panel.ready;
  expect(panel.el.querySelector(".market-problems li")?.textContent).toContain(
    "check this computer's date and time",
  );
  expect(panel.el.textContent).toContain("The markets offer nothing yet.");
});

it("draws nothing when no market had a problem", async () => {
  const { panel } = mountWith([], listed([]));
  await panel.ready;
  expect(panel.el.querySelector(".market-problems")).toBeNull();
  expect(problemsPart([], "en")).toBeNull();
});

it("says its heading in Korean, names a market that is not a URL as it is, and lets long words wrap", () => {
  const part = problemsPart(
    [{ market: "the desk's release list", message: "x".repeat(300) }],
    "ko",
  );
  expect(part?.querySelector(".market-problems-title")?.textContent).toBe(
    "문제가 있는 마켓이 있습니다",
  );
  expect(part?.querySelector("li")?.textContent).toBe(
    `the desk's release list: ${"x".repeat(300)}`,
  );
});
