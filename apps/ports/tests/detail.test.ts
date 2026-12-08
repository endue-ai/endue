// @vitest-environment jsdom
import { expect, it } from "vitest";
import { $, $$, listed, listening, mount, view, type Window, withMore } from "./harness";

/** Open the detail of the row that listens on `port`. */
function open(window: Window, port: number) {
  const row = window.app.state.rows.find((one) => one.port === port);
  expect(listed()).toContain(row?.id);
  $$("#rows [data-id]")
    .find((one) => one.dataset.id === row?.id)
    ?.click();
  return $("#detail");
}
const tree = () => $$("#detail .tree li").map((item) => item.textContent?.trim());

it("the detail shows the process tree up to its owner, every port it holds and why it was left", async () => {
  const window = await mount({
    computer: withMore(
      listening(605, [4100, 4101], { ppid: 602, command: "node api.js", folder: "/Users/person" }),
    ),
  });
  view("list");

  // An agent's server: the agent program, and what it started.
  let detail = open(window, 5173);
  expect(detail.textContent).toContain("Port 5173");
  expect(tree()).toEqual(["claude712", "node713"]);
  expect(detail.textContent).toContain("/Users/person/work/app");
  expect(detail.textContent).toContain("node /Users/person/work/app/scripts/dev-server.js");
  expect(detail.textContent).toContain("app on main");
  expect(detail.textContent).toContain("8:30");
  expect($("#detail .desk-callout").hidden).toBe(true);

  // A run's: from the run's own process down, with every port the process holds.
  detail = open(window, 4100);
  expect(tree()).toEqual(["claude601", "node602", "node605"]);
  expect($$("#detail .ports li").map((item) => item.textContent)).toEqual([
    "4100This computer only",
    "4101This computer only",
  ]);

  // A desk terminal's: from the tab's shell.
  open(window, 8000);
  expect(tree()).toEqual(["zsh620", "python3621"]);

  // One left behind says why, and what the network may reach is said in words.
  detail = open(window, 3000);
  expect(tree()).toEqual(["node810"]);
  expect($("#detail .desk-callout").textContent).toMatch(/left behind/i);
  expect($("#detail .desk-callout").textContent).toContain("app");
  expect(detail.textContent).toContain("Your network");
  window.close();

  // Why, when the owner is known: the run ended and its server went on.
  const ended = await mount({
    computer: withMore(listening(605, [4100], { ppid: 601, command: "node api.js" })),
  });
  expect(ended.app.state.rows.find(({ port }) => port === 4100)?.owner.kind).toBe("run");
  ended.computer.processes = ended.computer.processes
    .split("\n")
    .filter((line) => !/^ *60[1-4] /.test(line))
    .join("\n")
    .replace(/^605 601 /m, "605 1 ");
  ended.computer.sources["desk.agents.runs"] = { runs: [] };
  await ended.pass(2000);
  view("list");
  open(ended, 4100);
  expect($("#detail .desk-callout").textContent).toMatch(/claude.*ended/i);
  ended.close();
});
