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
  // The total and the sessions' table say it too; an account's item tells its status instead.
  for (const node of [$("#total .num"), $("#sessions")])
    expect(node.getAttribute("data-tip")).toMatch(SOURCE);
  expect($(`[data-key="pick:${CLAUDE}"]`).getAttribute("data-tip")).toMatch(
    /^5-hour limit 23\.5% used, resets in /,
  );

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

  // Permission refused: the person said no when asked. The error page, waiting on the person: what,
  // why and how to fix it, and the button that asks again; nothing more to show in its details.
  vi.useRealTimers();
  const refused = await mount({ granted: false, answer: false });
  expect($("#state").hidden).toBe(true);
  const panel = $("#failure");
  expect(panel.hidden).toBe(false);
  expect(panel.getAttribute("data-tone")).toBe("attention");
  expect(panel.getAttribute("role")).toBe("alert");
  expect(failure()).toEqual([
    "Usage may not read the agents' usage",
    "You did not allow Usage to read the local agents' accounts and limits.",
    "Ask again to allow it.",
  ]);
  expect($("#failure .desk-error-icon").getAttribute("name")).toBe("lock");
  expect($("#failure .desk-error-actions button").textContent).toBe("Ask again");
  expect($("#failure .desk-error-details").hidden).toBe(true);
  expect(refused.host.calls.filter((call) => call.method === "perm.request")).toHaveLength(1);
  expect(LIMITS).toHaveLength(2);
});

it("a failed read is the error page, the core's own words folded in its details", async () => {
  await mount({
    desk: {
      "desk.agents.accounts": () => {
        throw new Error("the core took too long");
      },
    },
  });
  expect($("#main").hidden).toBe(true);
  expect($("#state").hidden).toBe(true);
  expect($("#failure").hasAttribute("data-tone")).toBe(false);
  expect(failure()).toEqual([
    "Usage could not read the agents' usage",
    "The desk did not answer.",
    "Ask again in a moment.",
  ]);
  expect($("#failure .desk-error-icon").getAttribute("name")).toBe("alert");
  const details = $("#failure .desk-error-details");
  expect(details.hidden).toBe(false);
  expect(details.hasAttribute("open")).toBe(false);
  const facts = $$("#failure .desk-fact").map((fact) => [
    fact.querySelector("dt")?.textContent,
    fact.querySelector("dd")?.textContent,
  ]);
  expect(facts.map(([name]) => name)).toEqual(["Error code", "Time", "Message"]);
  expect(facts[0]?.[1]).toBe("failed");
  expect(facts[1]?.[1]).toMatch(/^\d\d:\d\d$/);
  expect(facts[2]?.[1]).toContain("the core took too long");
});

const failure = () =>
  [".desk-error-title", ".desk-error-cause", ".desk-error-fix"].map(
    (part) => $(`#failure ${part}`).textContent,
  );
