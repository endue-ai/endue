// @vitest-environment jsdom
// Needs you (ADR 0542): what waits for the person first, by how long it has waited, then what
// failed or finished while they were away and what has gone quiet, each card with why in one
// sentence and the actions that answer it. Seeing a card is the person's own mark, in Fleet's store.
import { afterEach, describe, expect, it } from "vitest";
import { LOCAL, mount, OBSERVED, pass, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

const started = async (options: Parameters<typeof mount>[0] = {}) => {
  const page = await mount(options);
  close = page.close;
  return page;
};

describe("Needs you", () => {
  it("lists what needs the person in order, each with its sentence and actions", async () => {
    const { needs, rest, lines, buttons } = await started();
    // Waiting, longest first; failed and not seen; quiet for ten minutes; done and not seen.
    expect(needs()).toEqual([
      "w-old",
      "w-ask",
      "w-new",
      "f-limit",
      "f-tests",
      "q-quiet",
      "q-observed",
      "d-pr",
      "d-bare",
    ]);
    // What needs nothing: a run active a minute ago under the line; a run that ended before Fleet
    // first ran, and a cancelled one, nowhere.
    expect(rest()).toEqual(["r-busy"]);

    expect(lines("w-old")).toEqual([
      "Waiting for your approval: git push",
      "site · main",
      "Started 30 minutes ago",
      "Last active 12 minutes ago",
      "Also writing in this folder: codex",
    ]);
    expect(buttons("w-old")).toEqual(["Review", "Deny"]);
    expect(lines("w-ask")).toEqual(["Asked you: Postgres or SQLite?", "Started 20 minutes ago"]);
    expect(buttons("w-ask")).toEqual(["Open"]);
    expect(lines("f-limit")[0]).toMatch(/^Stopped by its limit; resets at \S/u);
    expect(buttons("f-limit")).toEqual(["Open", "Remind me at the reset", "Dismiss"]);
    expect(lines("f-tests")).toEqual(["Failed: 3 tests failed", "Started 30 minutes ago"]);
    expect(buttons("f-tests")).toEqual(["Open", "Dismiss"]);
    expect(lines("q-quiet")).toEqual([
      "No activity for 15 minutes",
      "Started 30 minutes ago",
      "Last active 15 minutes ago",
    ]);
    expect(lines("q-observed")[1]).toBe("/work/build");
    expect(lines("d-pr")).toEqual(["Finished: Opened PR 12", "Started 30 minutes ago"]);
    expect(buttons("d-pr")).toEqual(["Open", "Dismiss"]);
    expect(lines("d-bare")[0]).toBe("Finished");
  });

  it("says nothing needs the person over the running runs", async () => {
    const { needs, rest, root } = await started({
      runs: [run("r-busy", "running", { activeAt: new Date().toISOString() })],
    });
    expect(needs()).toEqual([]);
    expect(root().querySelector(".attention-empty")?.textContent).toBe("Nothing needs you.");
    expect(rest()).toEqual(["r-busy"]);
  });

  it("offers Stop only where the desk can stop", async () => {
    const { buttons, button, calls, host } = await started();
    expect(buttons("w-old")).not.toContain("Stop");
    expect(buttons("q-observed")).toEqual(["Open"]);
    expect(buttons("q-quiet")).toEqual(["Open", "Stop"]);
    expect(buttons("r-busy")).toEqual(["Open", "Stop"]);

    button("q-quiet", "Stop")?.click();
    await pass();
    expect(calls.filter((call) => call.id === "endue.permissions.cancel-run")).toEqual([
      { id: "endue.permissions.cancel-run", args: { run: "q-quiet", source: LOCAL } },
    ]);
    // Named by its id, an observed run is still not the desk's to stop.
    await expect(host.invoke("desk.fleet.stop", { run: "q-observed" })).rejects.toThrow(
      /did not start this run/u,
    );
    expect(OBSERVED.connector).toBe("desk.agents.observed");
  });

  it("two runs in one folder name each other's agent", async () => {
    const { lines } = await started();
    expect(lines("w-old")).toContain("Also writing in this folder: codex");
    expect(lines("r-busy")).toContain("Also writing in this folder: claude");
  });

  it("opening or dismissing a card marks it seen and changes no item", async () => {
    const { needs, button, host, store, attention, calls } = await started();
    expect(await attention()).toMatchObject({ failed: 2, unseen: 2 });

    button("d-pr", "Dismiss")?.click();
    await pass();
    button("f-tests", "Open")?.click();
    await pass();
    expect(needs()).not.toContain("d-pr");
    expect(needs()).not.toContain("f-tests");
    expect(await attention()).toMatchObject({ failed: 1, unseen: 1 });
    expect(store.get("seen.desk.fleet")).toEqual(["d-pr", "f-tests"]);
    // Open showed the run's detail: an errand, which no window holds.
    const ran = calls.map((call) => call.id);
    expect(ran).not.toContain("endue.terminal.focus");
    expect(ran).not.toContain("desk.agents.open");
    expect((document.getElementById("detail") as HTMLElement).hidden).toBe(false);

    const methods = host.calls.map((call) => call.method);
    expect(methods).toContain("store.set");
    // Read the index, never wrote to it.
    expect(
      methods
        .filter((method) => method.startsWith("data."))
        .every((method) => ["data.query", "data.subscribe", "data.unsubscribe"].includes(method)),
    ).toBe(true);
  });

  it("opens an observed run in its terminal tab and a local agent's run in its window", async () => {
    const { host, calls } = await started();
    await host.invoke("desk.fleet.open-run", { run: "w-ask" });
    await host.invoke("desk.fleet.open-run", { run: "q-quiet" });
    expect(calls.map(({ id, args }) => [id, args])).toEqual(
      expect.arrayContaining([
        ["endue.terminal.focus", { process: "p-7" }],
        ["desk.agents.open", { agent: "codex" }],
      ]),
    );
  });
});
