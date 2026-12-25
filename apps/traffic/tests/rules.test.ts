// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MINUTE } from "../ui/journal-lines.js";
import { $, mount } from "./harness";
import { AS, lines, PROJECT, rulesWith, runOf, watching } from "./watching";

const ten = (networks: string[], countries: string[] = []) => ({ days: 10, networks, countries });

it("with every rule off and the window hidden no reader runs and no notice comes", async () => {
  for (const settings of [{}, { notices: true }, { notices: true, rules: rulesWith([]) }]) {
    const window = await mount({ hidden: true, settings });
    await window.pass(5 * MINUTE, 1_000);
    expect(window.spawned, JSON.stringify(settings)).toHaveLength(0);
    expect(window.notices).toHaveLength(0);
    window.close();
  }
});

it("every rule is off until notices are turned on once", async () => {
  const window = await mount({ hidden: true });
  await window.pass(MINUTE, 1_000);
  expect(window.samples()).toHaveLength(0);
  expect($("#notices-said").textContent).toContain("Traffic tells you nothing");
  // The rules alone turn nothing on.
  window.set("rules", rulesWith(["newNetwork", "listed"]));
  await window.pass(MINUTE, 1_000);
  expect(window.samples()).toHaveLength(0);

  $("#notices-switch").click();
  await window.settle();
  expect(window.settings.notices).toBe(true);
  await window.pass(61_000, 500);
  // Out of sight it looks every 15 seconds while a rule is on.
  const after = window.samples();
  expect(after).toHaveLength(5);
  expect(after.slice(1).map((at, n) => at - (after[n] ?? 0))).toEqual([
    15_000, 15_000, 15_000, 15_000,
  ]);
  expect($("#notices-said").textContent).toContain("New network and A listed address");

  // Off again, it stops; on again, the rules stay as they were left.
  $("#notices-switch").click();
  await window.settle();
  const had = window.samples().length;
  await window.pass(MINUTE, 1_000);
  expect(window.samples()).toHaveLength(had);
  window.close();

  // The first time, with no rule on yet, the switch turns every rule on.
  const fresh = await mount({ hidden: true });
  $("#notices-switch").click();
  await fresh.settle();
  const rules = fresh.settings.rules as Record<string, { on: boolean }>;
  expect(Object.values(rules).every(({ on }) => on)).toBe(true);
  expect(Object.keys(rules)).toHaveLength(5);
  fresh.close();
});

it("a new network gives one notice naming the program, the owner, the organisation and the country", async () => {
  const window = await watching({
    rules: ["newNetwork"],
    usual: { "program Engine": ten([AS.nz], ["DE"]) },
  });
  expect(window.notices).toEqual([
    {
      title: "App: Engine reached a new network",
      body: "Engine Helper connected to Test Transit (AS64502) in Germany, which it had not reached in the last 14 days.",
      level: "info",
      id: "n1",
    },
  ]);
  window.close();
});

it("the same network within the hour gives none, and a network inside the set gives none", async () => {
  const window = await watching({
    rules: ["newNetwork", "newCountry"],
    usual: { "program Engine": ten([AS.nz], ["DE"]), "program claude": ten([AS.jp], ["JP"]) },
    runs: [runOf()],
  });
  expect(window.notices.map(({ title }) => title)).toEqual(["App: Engine reached a new network"]);
  await window.pass(10 * MINUTE, 2_000);
  // Engine goes on with Test Transit, and claude with Sample Cloud, which it reached before.
  expect(window.notices).toHaveLength(1);
  window.close();
});

it("a new country gives one notice and a usual one none", async () => {
  const window = await watching({
    rules: ["newCountry"],
    usual: { "program Engine": ten([AS.de], ["NZ"]), "program claude": ten([], ["JP"]) },
    runs: [runOf()],
  });
  expect(window.notices.map(({ title, body }) => ({ title, body }))).toEqual([
    {
      title: "App: Engine reached a new country",
      body: "Engine Helper connected to Test Transit (AS64502) in Germany, a country it had not reached in the last 14 days.",
    },
  ]);
  await window.pass(MINUTE, 2_000);
  expect(window.notices).toHaveLength(1);
  window.close();
});

it("an owner still learning raises nothing", async () => {
  const window = await watching({
    usual: { "program Engine": { days: 0.5, networks: [AS.nz], countries: ["NZ"] } },
  });
  await window.pass(MINUTE, 2_000);
  // Nor do the owners it never saw, which start learning now.
  expect(window.notices).toHaveLength(0);
  window.close();
});

it("a run with agent access reaching outside its project's set gives A run reaching out", async () => {
  const usual = { [PROJECT]: ten([AS.jp], ["JP"]) };
  const window = await watching({
    rules: ["runReachingOut", "newNetwork"],
    usual,
    runs: [runOf()],
  });
  expect(window.notices).toEqual([
    {
      title: "A claude run reached out: Fix the login page",
      body: "It connected to Example Net (AS64500) in New Zealand, outside what its project usually reaches.",
      level: "warning",
      id: "n1",
    },
  ]);
  window.close();

  // Only while it runs: a run that ended is judged as any owner is.
  const ended = await watching({
    rules: ["runReachingOut"],
    usual,
    runs: [runOf({ state: "done" })],
  });
  await ended.pass(MINUTE, 2_000);
  expect(ended.notices).toHaveLength(0);
  ended.close();
});

it("a read-only run does not raise A run reaching out", async () => {
  const window = await watching({
    rules: ["runReachingOut"],
    usual: { [PROJECT]: ten([AS.jp], ["JP"]) },
    runs: [runOf({ access: "read-only" })],
  });
  await window.pass(MINUTE, 2_000);
  expect(window.notices).toHaveLength(0);
  window.close();
});

it("a large upload fires once when the bytes sent to one destination cross the threshold", async () => {
  let sent = 0;
  const upload = () => lines(["Engine Helper", 730, [["203.0.113.9", sent]]]);
  const window = await watching({ rules: ["largeUpload"], connections: upload() });
  /** Send this many megabytes over a minute, a little every 2 seconds. */
  const send = async (megabytes: number) => {
    for (let at = 0; at < 30; at += 1) {
      sent += Math.round((megabytes * 1_000_000) / 30);
      window.computer.connections = upload();
      await window.pass(2_000, 2_000);
    }
  };
  await send(20);
  await send(20);
  // 40 megabytes within 5 minutes: nothing.
  expect(window.notices).toHaveLength(0);
  await send(20);
  expect(window.notices.map(({ title, body, level }) => ({ title, body, level }))).toEqual([
    {
      title: "App: Engine sent a lot of data",
      body: "Engine Helper sent 50 MB to Test Transit (AS64502) in Germany within 5 minutes.",
      level: "info",
    },
  ]);
  // Over it still, no second one.
  await send(20);
  await send(20);
  expect(window.notices).toHaveLength(1);
  window.close();
});

it("a connection to a listed address or network gives a notice", async () => {
  const listed = { listed: { addresses: ["203.0.113.9", "2001:db8::/32"] } };
  const window = await watching({
    settings: { rules: rulesWith(["listed"], listed) },
  });
  // An address and a range, IPv4 and IPv6; owners still learning raise it too.
  expect(window.notices.map(({ title, level }) => ({ title, level }))).toEqual([
    { title: "Terminal tab: zsh connected to an address you listed", level: "warning" },
    { title: "App: Engine connected to an address you listed", level: "warning" },
  ]);
  expect(window.notices[1]?.body).toBe(
    "Engine Helper connected to Test Transit (AS64502) in Germany.",
  );
  await window.pass(MINUTE, 2_000);
  expect(window.notices).toHaveLength(2);
  window.close();
});
