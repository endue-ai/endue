// @vitest-environment jsdom
import { expect, it } from "vitest";
import { AS, lines, PROJECT, runOf, watching } from "./watching";

/** The run's node reaches New Zealand, Japan and Germany; the project usually reaches Japan only. */
const connections = lines([
  "node",
  602,
  [
    ["192.0.2.10", 3000],
    ["198.51.100.7", 2000],
    ["203.0.113.9", 1000],
  ],
]);
const marked = { v: 1, marks: [{ set: PROJECT, value: AS.de, label: "Test Transit" }] };

it("destinations for a run mark each one usual or new as the rules judged it", async () => {
  const window = await watching({
    rules: ["runReachingOut"],
    usual: { [PROJECT]: { days: 10, networks: [AS.jp], countries: ["JP"] } },
    runs: [runOf()],
    store: { marked },
    connections,
  });
  // The one destination that raised a notice is new; the marked and the usual one are usual.
  expect(window.notices.map(({ body }) => body)).toEqual([
    "It connected to Example Net (AS64500) in New Zealand, outside what its project usually reaches.",
  ]);
  const answer = await window.invoke("endue.traffic.destinations", { run: "run-7" });
  expect(answer.learning).toBeUndefined();
  expect(
    answer.destinations.map(({ address, verdict }: Record<string, unknown>) => [address, verdict]),
  ).toEqual([
    ["192.0.2.10", "new"],
    ["198.51.100.7", "usual"],
    ["203.0.113.9", "usual"],
  ]);
  // What is not asked for a run answers as before.
  const all = await window.invoke("endue.traffic.destinations", {});
  for (const one of all.destinations) expect(one).not.toHaveProperty("verdict");
  window.close();

  // A run whose project is still learning says so.
  const fresh = await watching({ rules: ["runReachingOut"], runs: [runOf()], connections });
  const learning = await fresh.invoke("endue.traffic.destinations", { run: "run-7" });
  expect(learning.learning).toBe(true);
  expect(learning.destinations).toHaveLength(3);
  expect(fresh.notices).toHaveLength(0);
  fresh.close();
});
