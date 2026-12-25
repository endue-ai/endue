import { describe, expect, it } from "vitest";
import { RunMatcher } from "./task-runs";

describe("which task a run of hers belongs to (ADR 0758)", () => {
  it("gives a run to the task whose call of that command is oldest", () => {
    const runs = new RunMatcher<string>();
    const got: string[] = [];
    runs.call("one", "desk.eris.progress", "c1");
    runs.call("two", "desk.eris.progress", "c2");
    runs.call("two", "endue.mail.latest", "c3");
    runs.run("desk.eris.progress").do((t) => got.push(t));
    runs.run("desk.eris.progress").do((t) => got.push(t));
    expect(got).toEqual(["one", "two"]);
  });

  it("holds a run heard before its step until the step comes", () => {
    const runs = new RunMatcher<string>();
    const got: string[] = [];
    const slot = runs.run("desk.eris.check");
    slot.do((t) => got.push(`check:${t}`));
    expect(got).toEqual([]);
    runs.call("three", "desk.eris.check", "c9");
    slot.do((t) => got.push(`after:${t}`));
    expect(got).toEqual(["check:three", "after:three"]);
  });

  it("lets go of an app's call when it comes back, and of a task's calls when it ends", () => {
    const runs = new RunMatcher<string>();
    const got: string[] = [];
    runs.call("one", "endue.mail.latest", "c1");
    runs.ended("c1");
    runs.call("two", "desk.eris.progress", "c2");
    runs.drop("two");
    runs.run("endue.mail.latest").do((t) => got.push(t));
    runs.run("desk.eris.progress").do((t) => got.push(t));
    expect(got).toEqual([]);
    // A later call claims the oldest run still waiting.
    runs.call("four", "endue.mail.latest", "c4");
    expect(got).toEqual(["four"]);
  });

  it("tells a run which call of the task it is: calls that run together start in order", () => {
    const runs = new RunMatcher<string>();
    const got: string[] = [];
    runs.call("one", "desk.windows.close", "c1");
    runs.call("one", "desk.windows.close", "c2");
    runs.run("desk.windows.close").do((t, call) => got.push(`${t}:${call}`));
    const early = runs.run("desk.agents.open");
    runs.call("one", "desk.agents.open", "c3");
    runs.run("desk.windows.close").do((t, call) => got.push(`${t}:${call}`));
    early.do((t, call) => got.push(`${t}:${call}`));
    expect(got).toEqual(["one:c1", "one:c2", "one:c3"]);
  });
});

it("only retires a call id in its own turn", () => {
  const runs = new RunMatcher<string>();
  runs.call("first", "desk.eris.delegate", "shared");
  runs.call("second", "desk.eris.delegate", "shared");
  runs.ended("shared", "second");
  const owners: string[] = [];
  runs.run("desk.eris.delegate").do((t) => owners.push(t));
  expect(owners).toEqual(["first"]);
});
