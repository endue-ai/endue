// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MINUTE } from "../ui/journal-lines.js";
import { $, $$, computer, createDisk, json, mount } from "./harness";
import { inUse } from "./places-fixtures";

it("endue.traffic.show opens the window filtered by owner, run or place", async () => {
  const command = json("app.json").contributes.commands.find(
    (one: { id: string }) => one.id === "endue.traffic.show",
  );
  expect(command.agent).toBe(true);
  expect(command.readOnly).toBe(true);

  const disk = createDisk();
  const window = await mount({ disk, store: { places: inUse(disk) }, computer: computer() });
  await window.pass(2 * MINUTE, 2_000);
  const listed = () => $$("#places .traffic-row").map((row) => row.dataset.id ?? "");
  const all = listed();
  expect(all.length).toBeGreaterThan(2);
  const opened = () => window.ran.filter(({ id }) => id === "desk.apps.open");
  const before = {
    store: [...window.store.keys()],
    settings: { ...window.settings },
    calls: window.calls.length,
  };

  await window.invoke("endue.traffic.show", { run: "run-7" });
  await window.settle();
  expect(opened()).toEqual([{ id: "desk.apps.open", args: { app: "endue.traffic" } }]);
  expect(listed().length).toBeGreaterThan(0);
  expect(
    window.stage.rows().every((row) => row.owner.kind === "run" && row.owner.runId === "run-7"),
  ).toBe(true);
  expect($("#filtered p").textContent).toBe("Only this agent run is shown.");

  await window.invoke("endue.traffic.show", { owner: "agent" });
  await window.settle();
  expect(window.stage.rows().map((row) => row.owner.kind)).toEqual(["agent"]);

  await window.invoke("endue.traffic.show", { place: "JP" });
  await window.settle();
  expect(window.stage.rows().map((row) => row.address)).toEqual(["198.51.100.7"]);
  await window.invoke("endue.traffic.show", { place: "Wellington" });
  await window.settle();
  expect(new Set(window.stage.rows().map((row) => row.address))).toEqual(new Set(["192.0.2.10"]));

  // With nothing, everything; a wrong owner is refused.
  await window.invoke("endue.traffic.show", {});
  await window.settle();
  expect(listed()).toEqual(all);
  await expect(window.invoke("endue.traffic.show", { owner: "robot" })).rejects.toThrow(
    /run, agent/,
  );
  expect(opened()).toHaveLength(5);

  // It changed nothing but the view: no store, setting or kill, no extra look.
  expect([...window.store.keys()]).toEqual(before.store);
  expect(window.settings).toEqual(before.settings);
  expect(window.killed).toEqual([]);
  expect(window.calls.slice(before.calls).filter((method) => method !== "store.get")).toEqual([]);
  window.close();

  // Where the desk cannot open apps by command, the window shows itself.
  const alone = await mount({
    computer: computer(
      { ...(await import("./fixtures")).macos },
      { sources: { "desk.apps.open": new Error("unknown") } },
    ),
  });
  await alone.invoke("endue.traffic.show", { owner: "agent" });
  expect(alone.shown()).toBe(1);
  alone.close();
});
