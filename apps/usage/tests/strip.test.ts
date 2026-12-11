// @vitest-environment jsdom
// The strip opens only by its command or its setting, as a further window of Usage floated and
// pinned above the others, and holds one bar per account: that account's tightest window, as the
// main page names it.
import { afterEach, expect, it, vi } from "vitest";
import { ACCOUNTS } from "./fixtures";
import { $, $$, type Call, channels, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const opened = (calls: Call[]) => calls.filter((call) => call.id === "desk.apps.open");

it("the strip opens only by its command or setting and shows each account's tightest window", async () => {
  const link = channels();
  const main = await mount({ channel: link });
  for (const tab of ["month", "today"]) $(`[data-span="${tab}"]`).click();
  main.emit("limits");
  await pass(60_000, 1000);
  expect(opened(main.calls)).toEqual([]);

  // What the main page says of each account's tightest window.
  const tightest = ACCOUNTS.map(
    (account: { id: string }) => $(`[data-key="pick:${account.id}"] .desk-list-desc`).textContent,
  );
  expect(tightest).toEqual([
    "5-hour limit 23.5% used, resets in 1h 59m",
    "5-hour limit 14.5% used, resets in 3h 19m",
  ]);

  // The command opens it as a further window, floated and pinned above the others.
  await main.invoke("endue.usage.show-strip");
  const [open] = opened(main.calls);
  expect(open?.args).toEqual({ app: "endue.usage", another: true });
  const key = [...main.windows.keys()][0] ?? "";
  const after = main.calls
    .slice(main.calls.indexOf(open as never) + 1)
    .map((call) => [call.id, call.args]);
  expect(after).toEqual([
    ["desk.windows.float", { window: key, floating: true }],
    ["desk.windows.pin", { window: key, pinned: true }],
    ["desk.windows.resize", { window: key, w: 300, h: 160 }],
  ]);

  // That window's page hears it is the strip, and draws one bar per account.
  const strip = await mount({ instance: key, channel: link, now: Date.now() });
  expect(strip.started().strip).toBe(true);
  expect($("#main").hidden).toBe(true);
  expect($("#strip").hidden).toBe(false);
  const rows = $$("#strip .strip-row");
  expect(rows.map((row) => row.getAttribute("data-account"))).toEqual(
    ACCOUNTS.map((one: { id: string }) => one.id),
  );
  expect(
    rows.map((row) => [row.getAttribute("data-percent"), row.querySelector(".left")?.textContent]),
  ).toEqual([
    ["23.5", "1h 59m"],
    ["14.5", "3h 19m"],
  ]);
  // The strip runs no command of its own.
  expect(strip.calls.map((call) => call.id).filter((id) => !id.startsWith("desk.agents."))).toEqual(
    [],
  );

  // Again, the command closes it.
  await main.invoke("endue.usage.show-strip");
  expect(main.calls.map((call) => call.id)).toContain("desk.windows.close");
  expect(main.windows.size).toBe(0);

  // The setting keeps it open from the start.
  vi.useRealTimers();
  const kept = await mount({ settings: { "endue.usage.strip": true } });
  expect(opened(kept.calls)).toHaveLength(1);
});
