// @vitest-environment jsdom
import { expect, it } from "vitest";
import { DAY } from "../ui/baseline.js";
import { placeOf } from "../ui/journal-lines.js";
import { $, $$ } from "./harness";
import { AS, lines, watching } from "./watching";

const engine = { kind: "app", name: "Engine" } as const;
const reach = (to: string[]) =>
  lines(["Engine Helper", 730, to.map((address): [string, number] => [address, 100])]);
const rowOf = (id: string) => $$("#places .traffic-row").find((one) => one.dataset.id === id);

it("marking as usual removes later notices for that owner and network, is listed, and is undone from the list", async () => {
  const window = await watching({
    rules: ["newNetwork"],
    settings: { baseline: 1 },
    usual: { "program Engine": { days: 10, networks: [AS.nz], countries: ["DE"] } },
    connections: reach(["203.0.113.9"]),
  });
  expect(window.notices).toHaveLength(1);
  expect($("#marked").hidden).toBe(true);

  // Marked from the destination's detail, it is listed under Marked as usual.
  rowOf(placeOf(engine, "203.0.113.9"))?.querySelector("button")?.click();
  await window.settle();
  $$("#detail-actions button")
    .find((one) => one.textContent === "Mark as usual")
    ?.click();
  await window.settle();
  expect($("#marked").hidden).toBe(false);
  expect($$("#marked li").map((li) => li.querySelector(".desk-list-title")?.textContent)).toEqual([
    "App: Engine · Test Transit (AS64502)",
  ]);
  expect(window.store.get("marked")).toMatchObject({
    marks: [{ set: "program Engine", value: AS.de }],
  });
  expect($$("#detail-actions button").map((one) => one.textContent)).not.toContain("Mark as usual");

  // Two days away, Test Transit is out of the usual set; marked, it tells nothing when it comes back.
  window.computer.connections = reach([]);
  await window.pass(10_000, 2_000);
  window.clock.advance(2 * DAY);
  await window.pass(10_000, 2_000);
  window.computer.connections = reach(["203.0.113.9"]);
  await window.pass(10_000, 2_000);
  expect(window.notices).toHaveLength(1);

  // Removed from the list, the next reach tells again.
  const remove = $("#marked li button");
  expect(remove.getAttribute("aria-label")).toBe(
    "Remove App: Engine · Test Transit (AS64502) from what is usual",
  );
  remove.click();
  await window.settle();
  expect($("#marked").hidden).toBe(true);
  expect(window.store.get("marked")).toMatchObject({ marks: [] });
  await window.pass(10_000, 2_000);
  expect(window.notices).toHaveLength(2);
  expect(window.notices[1]?.title).toBe("App: Engine reached a new network");
  window.close();
});

it("the rows of an owner still learning say Still learning", async () => {
  const window = await watching({
    rules: ["newNetwork"],
    usual: { "program Engine": { days: 10, networks: [AS.de], countries: ["DE"] } },
  });
  const learning = (id: string) => rowOf(id)?.querySelector<HTMLElement>(".traffic-learning");
  // Engine has ten days; the agent claude was never seen before.
  expect(learning(placeOf(engine, "203.0.113.9"))?.hidden).toBe(true);
  const claude = learning(placeOf({ kind: "agent", program: "claude", pid: 712 }, "198.51.100.7"));
  expect(claude?.hidden).toBe(false);
  expect(claude?.textContent).toBe("Still learning");
  window.close();

  // With notices off, no row says it.
  const off = await watching({ settings: { notices: false } });
  expect($$(".traffic-learning").every((one) => one.hidden)).toBe(true);
  expect($$(".traffic-learning").length).toBeGreaterThan(0);
  off.close();
});
