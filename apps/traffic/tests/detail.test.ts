// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MINUTE } from "../ui/journal-lines.js";
import { macos, PROC, TCP } from "./fixtures";
import { $, $$, computer, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

/** The first look, and claude reaching Wellington too: two owners at one address. */
const both = `${macos.looks[0]}09:00:00.000117,claude.712,,,50,50,${PROC}
09:00:00.000118,tcp4 10.0.0.20:50020<->192.0.2.10:443,en0,Established,50,50,${TCP}
`;

const openRow = (match: (id: string) => boolean) =>
  $$("#places .traffic-row")
    .find((row) => match(row.dataset.id ?? ""))
    ?.querySelector("button")
    ?.click();

it("a destination's detail lists its processes and ports, a sparkline per owner and the caveat", async () => {
  const disk = createDisk();
  const window = await mount({
    disk,
    store: { places: inUse(disk) },
    computer: computer(macos, { connections: both }),
  });
  await window.settle();
  await window.pass(2 * MINUTE, 2_000);
  expect($("#detail").hidden).toBe(true);
  const row = window.stage
    .rows()
    .find((one) => one.address === "192.0.2.10" && one.owner.kind === "run");
  openRow((id) => id === row?.id);
  await window.settle();
  expect($("#detail").hidden).toBe(false);
  expect($("#detail-title").textContent).toBe("192.0.2.10");
  const facts = $("#detail-facts").textContent ?? "";
  expect(facts).toContain("node (602)");
  expect(facts).toContain("Ports443");
  expect(facts).toContain("Around Wellington, New Zealand");
  expect(facts).toContain("Example Net (AS64500)");
  const sparks = $$("#detail-sparks li");
  expect(sparks).toHaveLength(2);
  expect(
    sparks.map((li) => li.querySelector("polyline")?.getAttribute("points")?.split(" ").length),
  ).toEqual([expect.any(Number), expect.any(Number)]);
  const said = sparks.map((li) => li.textContent ?? "");
  expect(said.some((text) => text.includes("Agent run: claude: "))).toBe(true);
  expect(said.some((text) => text.includes("Agent: claude: "))).toBe(true);
  expect($("#detail-caveat").textContent).toBe(
    "The place is the database's answer, from a database of Nov 1, 2026. It is approximate and may be wrong.",
  );
  expect(window.stage.view.state.selected).toBe(row?.id);
  $("#detail-close").click();
  await window.settle();
  expect($("#detail").hidden).toBe(true);
  window.close();

  // Without a database it says the address is Unplaced.
  const unplaced = await mount();
  await unplaced.settle();
  openRow((id) => id.endsWith(" 192.0.2.10"));
  await unplaced.settle();
  expect($("#detail-caveat").textContent).toBe(
    "No database places this address, so it is Unplaced.",
  );
  unplaced.close();
});
