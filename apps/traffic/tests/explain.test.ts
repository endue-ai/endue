// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MINUTE } from "../ui/journal-lines.js";
import { $, $$, computer, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const SUMMARY = "Likely a test server the agent's run reaches.";
const NONE = "The desk's brain did not answer. It may be off or not allowed.";

/** The window with run-7's node at Wellington open in the detail. */
async function opened(brain?: (params: unknown) => unknown, grants = true) {
  const disk = createDisk();
  const window = await mount({
    disk,
    store: { places: inUse(disk) },
    computer: computer(),
    brain,
    grants,
  });
  await window.pass(2 * MINUTE, 2_000);
  const row = window.stage
    .rows()
    .find((one) => one.address === "192.0.2.10" && one.owner.kind === "run");
  $$("#places .traffic-row")
    .find((one) => one.dataset.id === row?.id)
    ?.querySelector("button")
    ?.click();
  await window.settle();
  expect($("#detail").hidden).toBe(false);
  return window;
}

const asks = (window: Awaited<ReturnType<typeof opened>>) =>
  window.asked.filter(({ method }) => method === "brain.ask");

it("What is this? sends only the program name, owner kind, network organisation and country", async () => {
  const window = await opened(() => ({ summary: SUMMARY }));
  $("#explain").click();
  // What would go is shown first.
  expect($("#explain-review").hidden).toBe(false);
  expect(
    $$("#explain-values dt").map(
      (term, at) => `${term.textContent}: ${$$("#explain-values dd")[at]?.textContent}`,
    ),
  ).toEqual(["Program: node", "Owner: Agent run", "Network: Example Net", "Country: New Zealand"]);
  $("#explain-send").click();
  await window.settle();
  const [ask] = asks(window);
  expect(ask).toBeDefined();
  const { prompt, tool, scope } = (ask as { params: unknown }).params as {
    prompt: string;
    tool: { name: string };
    scope: unknown;
  };
  expect(scope).toEqual({ permission: "brain:ask" });
  expect(tool.name).toBe("explain_destination");
  const facts = JSON.parse(prompt.slice(prompt.indexOf("{"), prompt.lastIndexOf("}") + 1));
  expect(facts).toEqual({ program: "node", owner: "run", network: "Example Net", country: "NZ" });
  // No address, port, folder, command line, run or project.
  for (const kept of [
    "192.0.2.10",
    "10.0.0.20",
    "443",
    "50001",
    "/Users",
    "work/app",
    "test-runner",
    "run-7",
    "s-run-7",
    "AS64500",
  ])
    expect(prompt).not.toContain(kept);
  expect($("#explain-answer").textContent).toBe(SUMMARY);
  window.close();
});

it("nothing is asked of the brain without a yes, each time", async () => {
  const window = await opened(() => ({ summary: SUMMARY }));
  $("#explain").click();
  $("#explain-cancel").click();
  await window.settle();
  expect($("#explain-review").hidden).toBe(true);
  expect(asks(window)).toHaveLength(0);
  $("#explain").click();
  $("#explain-send").click();
  await window.settle();
  expect(asks(window)).toHaveLength(1);
  // A second question shows the values again and waits for its own yes.
  $("#explain").click();
  await window.settle();
  expect($("#explain-review").hidden).toBe(false);
  expect(asks(window)).toHaveLength(1);
  $("#explain-send").click();
  await window.settle();
  expect(asks(window)).toHaveLength(2);
  window.close();

  // With no brain, or one not allowed, a fixed sentence stands and nothing more is asked.
  const none = await opened();
  $("#explain").click();
  $("#explain-send").click();
  await none.settle();
  expect($("#explain-answer .desk-error-title").textContent).toBe(NONE);
  expect($("#explain-answer .desk-error-panel").dataset.tone).toBe("warning");
  $("#explain-answer .desk-error-close").click();
  expect($("#explain-answer").hidden).toBe(true);
  none.close();
  const denied = Object.assign(new Error("denied"), { code: "permission_denied" });
  const refused = await opened(() => denied, false);
  $("#explain").click();
  $("#explain-send").click();
  await refused.settle();
  expect(refused.requests).toEqual([
    {
      permission: { permission: "brain:ask" },
      reason: "To say what a destination is, from its program, owner, network and country.",
    },
  ]);
  expect(asks(refused)).toHaveLength(1);
  expect($("#explain-answer .desk-error-title").textContent).toBe(NONE);
  refused.close();
});
