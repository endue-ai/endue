// @vitest-environment jsdom
// What the page says: every number with its source and age, each gauge as one sentence, and its
// other states as sentences.
import { afterEach, expect, it, vi } from "vitest";
import { CLAUDE, LIMITS, limitsOf, REACHED, reached, usageAnswer } from "./fixtures";
import { $, $$, mount } from "./harness";

afterEach(() => vi.useRealTimers());

const SOURCE =
  /from the program's (session file, as of|status report, as of|session files, counted at) \d\d:\d\d/;

it("every number names its source and age on focus, and a gauge reads as its sentence", async () => {
  await mount();
  const numbers = $$(".num");
  expect(numbers.length).toBeGreaterThan(8);
  const tip = $("#tip");
  for (const number of numbers) {
    expect(number.getAttribute("tabindex"), number.outerHTML).toBe("0");
    number.focus();
    expect(document.activeElement).toBe(number);
    expect(tip.hidden, number.outerHTML).toBe(false);
    expect(tip.textContent, number.outerHTML).toMatch(SOURCE);
    expect(number.getAttribute("aria-describedby")).toBe("tip");
  }
  // The gauges' own: the session file for Codex's windows, the status report for Claude Code's.
  $(`[data-key="percent:${CLAUDE}:five_hour"]`).focus();
  expect(tip.textContent).toMatch(/^from the program's status report, as of \d\d:\d\d$/);
  $('[data-key^="percent:"][data-key$=":primary"]').focus();
  expect(tip.textContent).toMatch(/^from the program's session file, as of \d\d:\d\d$/);
  // The account rows and the sessions' table say it too.
  for (const node of [...$$("button.pick[data-tip]"), $("#sessions")])
    expect(node.getAttribute("data-tip")).toMatch(SOURCE);

  vi.useRealTimers();
  await mount({ now: REACHED.now, limits: [limitsOf(CLAUDE, "claude", [reached])] });
  expect($(".gauge").getAttribute("aria-label")).toBe(
    "72 percent used, resets in 1 hour 10 minutes, reached at 16:40 at this pace",
  );
  expect($(".gauge").getAttribute("role")).toBe("group");
});

it("the four states are sentences", async () => {
  const said = () => [$("#state .desk-empty-title").textContent, $("#state .body").textContent];

  // No agent program found.
  await mount({ accounts: [], limits: [] });
  expect($("#state").hidden).toBe(false);
  expect($("#main").hidden).toBe(true);
  expect(said()).toEqual([
    "No agent program found",
    "Usage shows Claude Code and Codex accounts once either program has been used on this computer.",
  ]);

  // A desk that serves no local agents: its commands are not there.
  vi.useRealTimers();
  await mount({
    desk: { "desk.agents.accounts": null, "desk.agents.limits": null, "desk.agents.usage": null },
  });
  expect(said()).toEqual([
    "Local agents are not turned on",
    "This desk reads no local agent programs. Turn on local agents in Settings to see their usage here.",
  ]);

  // Still counting, with how far.
  vi.useRealTimers();
  await mount({
    usage: (args) => ({
      ...usageAnswer(args as never),
      complete: false,
      countedThrough: "2026-11-04T13:00:00Z",
    }),
  });
  expect($("#main").hidden).toBe(false);
  expect($("#counting").hidden).toBe(false);
  const through = Date.parse("2026-11-04T13:00:00Z");
  const time = new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
  expect($("#counting").textContent).toBe(
    `Still counting: counted through ${day.format(through)}, ${time.format(through)}`,
  );

  // Permission refused: the person said no when asked.
  vi.useRealTimers();
  const refused = await mount({ granted: false, answer: false });
  expect(said()).toEqual([
    "Usage may not read the agents' usage",
    "You did not allow Usage to read the local agents' accounts and limits. Ask again to allow it.",
  ]);
  expect($("#state button").hidden).toBe(false);
  expect(refused.host.calls.filter((call) => call.method === "perm.request")).toHaveLength(1);
  expect(LIMITS).toHaveLength(2);
});
