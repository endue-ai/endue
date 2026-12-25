// @vitest-environment jsdom
import { expect, it } from "vitest";
import { end, listening, take } from "./harness";
import { QUARTER, told, WATCH, watching } from "./watching";

it("a watched port taken between two samples gives exactly one notice, naming the process and its owner", async () => {
  const window = await watching([WATCH.port(4000)]);
  await window.pass(QUARTER, 1_000);
  expect(window.notices).toEqual([]);

  // A server starts in the desk's terminal tab, between two samples.
  take(window.computer, listening(900, [4000], { ppid: 620, command: "node serve.js" }));
  await window.pass(QUARTER, 1_000);
  expect(told(window)).toEqual([
    { title: "Port 4000 is taken", body: "node (Terminal tab: zsh) listens on it." },
  ]);
  expect(window.notices[0]).toMatchObject({ level: "info", scope: { permission: "ui:notify" } });

  // While it stays taken nothing more is said.
  await window.pass(4 * QUARTER, 1_000);
  expect(window.notices).toHaveLength(1);

  // Freed, then taken again.
  end(window.computer, 900);
  await window.pass(QUARTER, 1_000);
  expect(told(window)[1]).toEqual({
    title: "Port 4000 is free",
    body: "Nothing listens on it now.",
  });
  await window.pass(2 * QUARTER, 1_000);
  take(window.computer, listening(901, [4000], { command: "python3 -m http.server 4000" }));
  await window.pass(QUARTER, 1_000);
  expect(told(window)).toHaveLength(3);
  expect(told(window)[2]).toEqual({
    title: "Port 4000 is taken",
    body: "python3 (Unknown) listens on it.",
  });
  window.close();
});
