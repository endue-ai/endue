// @vitest-environment jsdom
// The quiet hours (ADR 0543): inside them Fleet raises nothing and plays nothing; at their end one
// notice lists what still waits, without what was answered meanwhile; an approval may come through.
import { afterEach, expect, it } from "vitest";
import { ago, mount, NOW, pass, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

/** The local time `minutes` after the tests' clock, as the setting writes it. */
const at = (minutes: number) => {
  const time = new Date(NOW + minutes * 60_000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(time.getHours())}:${two(time.getMinutes())}`;
};
const now = () => new Date().toISOString();
const idle = (id: string) => run(id, "running", { activeAt: ago(0), updatedAt: ago(0) });
const asking = (id: string, agent: string) =>
  run(id, "waiting", { agent, waitingFor: "answer", question: "Which one?", updatedAt: now() });

it("notices are held in quiet hours and summed up after", async () => {
  const page = await mount({
    runs: ["a", "b", "c", "d"].map(idle),
    settings: { "quiet-hours": { start: at(-60), end: at(30) }, sound: "needs-you" },
  });
  close = page.close;
  const { host, notices, played } = page;
  host.upsert(run("a", "failed", { agent: "eris", result: "Broke", endedAt: now() }));
  host.upsert(asking("b", "codex"));
  host.upsert(asking("c", "claude"));
  await pass(60_000, 10_000);
  expect(notices).toEqual([]);
  expect(played).toEqual([]);

  // An approval comes through at once, without a tone.
  host.upsert(
    run("d", "waiting", {
      waitingFor: "approval",
      approval: "ap-d",
      command: "make deploy",
      updatedAt: now(),
    }),
  );
  await pass();
  expect(notices.map((notice) => notice.body)).toEqual(["Waiting for your approval: make deploy"]);
  expect(played).toEqual([]);

  // c is answered meanwhile; at the end, one notice for what still waits.
  host.upsert(run("c", "running", { activeAt: now(), updatedAt: now() }));
  await pass(29 * 60_000, 60_000);
  expect(notices).toHaveLength(2);
  expect(notices[1]).toMatchObject({
    title: "2 runs waited through the quiet hours",
    body: "codex: question, eris: failed",
    action: { command: "desk.fleet.open", args: { type: "attention" } },
  });
  expect(played).toEqual(["needs-you"]);

  // Past the hours, a run is told as it comes.
  host.upsert(asking("e", "codex"));
  await pass();
  expect(notices).toHaveLength(3);
});

it("holds approvals too when asked", async () => {
  const page = await mount({
    runs: [idle("d")],
    settings: { "quiet-hours": { start: at(-60), end: at(30) }, "quiet-approvals": false },
  });
  close = page.close;
  page.host.upsert(
    run("d", "waiting", { waitingFor: "approval", approval: "ap-d", updatedAt: now() }),
  );
  await pass();
  expect(page.notices).toEqual([]);
  await pass(30 * 60_000, 60_000);
  expect(page.notices.map((notice) => notice.body)).toEqual([
    "Waiting for your approval in its terminal: Run d",
  ]);
});
