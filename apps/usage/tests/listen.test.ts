// @vitest-environment jsdom
// Usage only listens: it reads on start and when a change event says so, and nothing else reaches
// the bridge; the countdowns redraw on the clock and ask nothing, and stop while out of sight.

import { afterEach, expect, it, vi } from "vitest";
import type { BridgeRequest } from "../../../packages/bridge/src/index";
import { READS } from "../ui/source.js";
import { CLAUDE } from "./fixtures";
import { $, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;
// biome-ignore lint/suspicious/noExplicitAny: a request's params, one shape per method.
const idOf = (call: BridgeRequest) => (call.params as any)?.id as string | undefined;

it("the bridge hears only reads, subscriptions, settings and ui", async () => {
  const usage = await mount({ granted: false, answer: true });
  usage.emit("usage");
  await pass();
  usage.emit("limits");
  await pass();
  usage.hide();
  await pass(3 * MINUTE, 1000);
  usage.emit("limits");
  usage.show();
  await pass(MINUTE, 1000);

  const reads = new Set<string>(Object.values(READS));
  const methods = new Set<string>();
  for (const call of usage.host.calls) {
    methods.add(call.method);
    if (call.method === "cmd.invoke") expect(reads.has(idOf(call) ?? ""), idOf(call)).toBe(true);
    else
      expect(call.method).toMatch(
        /^(events\.(subscribe|unsubscribe)|settings\.\w+|store\.(get|set)|ui\.[\w.]+|perm\.\w+|cmd\.answer)$/,
      );
  }
  expect([...methods].sort()).toEqual([
    "cmd.invoke",
    "events.subscribe",
    "perm.request",
    "settings.get",
    "store.get",
  ]);
  // Asked for the declared scopes, and only those.
  const asked = usage.host.calls
    .filter((call) => call.method === "perm.request")
    // biome-ignore lint/suspicious/noExplicitAny: perm.request's params.
    .map((call) => (call.params as any).permission);
  expect(asked).toEqual([
    { permission: "cmd:invoke", ids: Object.values(READS) },
    { permission: "events:subscribe", names: ["agents.usage.changed", "agents.limits.changed"] },
  ]);
  // The reporter's install and remove were not pressed, so not run.
  expect(usage.calls.map((call) => call.id)).not.toContain("desk.agents.reporter-install");
  expect(usage.calls.map((call) => call.id)).not.toContain("desk.agents.reporter-remove");
});

it("no timer asks the core", async () => {
  const usage = await mount();
  const count = () => usage.host.calls.length;
  const left = () => $(`[data-key="left:${CLAUDE}:five_hour"]`).textContent;
  const before = count();
  expect(left()).toBe("2h");

  // Ten minutes with no change event: no call, while the countdown redraws by the minute.
  await pass(MINUTE + 1000, 1000);
  expect(left()).toBe("1h 59m");
  await pass(9 * MINUTE, 1000);
  expect(left()).toBe("1h 50m");
  expect(count()).toBe(before);

  // Hidden, the redraws stop too; shown again, it is drawn as it is now.
  usage.hide();
  await pass(5 * MINUTE, 1000);
  expect(left()).toBe("1h 50m");
  expect(vi.getTimerCount()).toBe(0);
  usage.show();
  await pass();
  expect(left()).toBe("1h 45m");
  expect(count()).toBe(before);

  // One change event makes one refresh: the accounts, the span's rows and the runs, or the limits.
  const invoked = () => usage.calls.map((call) => call.id);
  const was = invoked().length;
  usage.emit("usage");
  await pass();
  expect(invoked().slice(was)).toEqual([
    ...[READS.accounts, READS.usage, READS.usage, READS.usage],
    READS.runs,
  ]);
  const then = invoked().length;
  usage.emit("limits");
  await pass();
  expect(invoked().slice(then)).toEqual([READS.limits]);
});
