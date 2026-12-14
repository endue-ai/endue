import { describe, expect, it } from "vitest";
import { RunMatcher } from "./task-runs";

describe("which task a run of hers belongs to (ADR 0757)", () => {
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
});
