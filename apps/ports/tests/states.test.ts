// @vitest-environment jsdom

import { PROGRAMS } from "@endue-ai/owners/index.js";
import { expect, it } from "vitest";
import { $, $$, computer, mount, view } from "./harness";

const state = () => $("#state");
const sentence = () => state().textContent ?? "";
/** Nothing of a table, a radar or a count shows. */
const bare = () => {
  expect(state().hidden).toBe(false);
  expect($("#radar").hidden).toBe(true);
  expect($("#list").hidden).toBe(true);
  expect($("#count").textContent).toBe("");
  expect(sentence()).toMatch(/\p{L}.*[.。]/u);
  expect(sentence()).not.toMatch(/\b0\b/);
  expect($$("#state .desk-btn-primary").length).toBeLessThanOrEqual(1);
};

it("each state is a sentence with a way forward", async () => {
  const nothing = await mount({ computer: { ...computer(), listeners: "" } });
  for (const name of ["list", "radar"] as const) {
    view(name);
    bare();
    expect(sentence()).toContain("Nothing is listening");
    expect(sentence()).toContain("Start a server");
  }
  nothing.close();

  // The person said no: it looks no more until they ask again, which asks them once.
  const fails = { ps: "permission_denied", lsof: "permission_denied" };
  const refused = await mount({ computer: computer(undefined, { fails }), grants: false });
  bare();
  expect(sentence()).toContain("not allowed");
  const tried = refused.spawned.length;
  await refused.pass(60_000, 1_000);
  expect(refused.spawned).toHaveLength(tried);
  expect(refused.requests).toHaveLength(0);
  const again = () => $("#state button");
  expect(again().textContent).toBe("Ask again");
  again().click();
  await refused.settle();
  expect(refused.requests).toHaveLength(1);
  expect(refused.requests[0]).toMatchObject({
    permission: { permission: "proc:spawn", commands: PROGRAMS.macos },
    again: true,
  });
  bare();
  refused.grant(true);
  again().click();
  await refused.settle();
  expect(refused.requests).toHaveLength(2);
  expect(state().hidden).toBe(true);
  expect(refused.app.state.rows).toHaveLength(7);
  refused.close();

  // An agent that asks meanwhile hears the same sentence.
  const told = await mount({ computer: computer(undefined, { fails }), hidden: true });
  await expect(told.invoke("endue.ports.list")).rejects.toThrow(/not allowed/);
  told.close();

  const elsewhere = await mount({ computer: { ...computer(), platform: "windows" } });
  bare();
  expect(sentence()).toMatch(/macOS.*Linux/);
  await elsewhere.pass(10_000, 1_000);
  expect(elsewhere.spawned).toEqual([]);
  elsewhere.close();

  const missing = await mount({ computer: computer(undefined, { fails: { lsof: "not_found" } }) });
  bare();
  expect(sentence()).toContain("/usr/sbin/lsof");
  missing.computer.fails = {};
  $("#state button").click();
  await missing.settle();
  expect(state().hidden).toBe(true);
  missing.close();

  // Filters that leave nothing say so, and one press takes them off.
  const narrowed = await mount();
  await narrowed.invoke("endue.ports.open", { text: "no such port" });
  bare();
  $("#state button").click();
  expect(state().hidden).toBe(true);
  expect(narrowed.app.state.shown).toHaveLength(7);
  narrowed.close();
});
