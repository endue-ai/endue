// @vitest-environment jsdom
import { expect, it } from "vitest";
import { placeOf } from "../ui/journal-lines.js";
import { $, $$, json } from "./harness";
import { runOf, watching } from "./watching";

const engine = { kind: "app", name: "Engine" } as const;
const run7 = { kind: "run", runId: "run-7", agent: "claude", sessionId: "s-run-7" } as const;

/** Open a destination's detail as a click on its row does, and the buttons it offers. */
async function open(window: Awaited<ReturnType<typeof watching>>, id: string) {
  const row = $$("#places .traffic-row").find((one) => one.dataset.id === id);
  row?.querySelector("button")?.click();
  await window.settle();
  expect($("#detail").hidden).toBe(false);
  return $$("#detail-actions button");
}
const said = (buttons: HTMLElement[]) => buttons.map((one) => one.textContent);

it("Stop this process opens the Ports review and Traffic sends nothing itself", async () => {
  const window = await watching({ rules: [] });
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons)).toEqual(["Mark as usual", "Stop this process: Engine Helper (730)"]);
  buttons[1]?.click();
  await window.settle();
  // One command of Ports', with the pid and when the process started, as Ports names a process.
  expect(window.ran.filter(({ id }) => id.endsWith(".stop"))).toEqual([
    {
      id: "endue.ports.stop",
      args: { pid: 730, started: expect.stringMatching(/^2026-11-29T07:59:00/) },
    },
  ]);
  expect($("#detail-said").textContent).toBe("Ports shows the stop for you to review.");
  // Nothing but the readers ran, and nothing was killed.
  const readers: string[] = json("app.json").permissions[0].commands;
  expect(window.spawned.filter(({ program }) => !readers.includes(program))).toEqual([]);
  expect(window.killed).toEqual([]);
  window.close();
});

it("with Ports off the action is absent", async () => {
  const window = await watching({ rules: [], offered: ["desk.agents.stop"] });
  const buttons = await open(window, placeOf(engine, "203.0.113.9"));
  expect(said(buttons)).toEqual(["Mark as usual"]);
  window.close();
});

it("Stop this run runs desk.agents.stop", async () => {
  const window = await watching({ rules: [], runs: [runOf()] });
  const buttons = await open(window, placeOf(run7, "192.0.2.10"));
  expect(said(buttons)).toEqual([
    "Mark as usual",
    "Stop this process: node (602)",
    "Stop this run",
  ]);
  buttons[2]?.click();
  await window.settle();
  expect(window.ran.filter(({ id }) => id.endsWith(".stop"))).toEqual([
    { id: "desk.agents.stop", args: { runId: "run-7" } },
  ]);
  expect($("#detail-said").textContent).toBe("The desk was asked to stop the run.");
  // One that cannot be handed over says why, and the words go when they are read.
  window.computer.sources["desk.agents.stop"] = new Error(
    "desk.agents.stop: failed: That run has ended.",
  );
  $$("#detail-actions button")[2]?.click();
  await window.settle();
  expect($("#detail-said .desk-error-title").textContent).toBe(
    "The stop could not be handed over. That run has ended.",
  );
  $("#detail-said .desk-error-close").click();
  expect($("#detail-said").textContent).toBe("");
  // A row no run owns has no such action.
  expect(said(await open(window, placeOf(engine, "203.0.113.9")))).not.toContain("Stop this run");
  window.close();

  // Absent while the runtime does not offer it.
  const older = await watching({ rules: [], runs: [runOf()], offered: ["endue.ports.stop"] });
  expect(said(await open(older, placeOf(run7, "192.0.2.10")))).toEqual([
    "Mark as usual",
    "Stop this process: node (602)",
  ]);
  older.close();
});
