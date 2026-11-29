// The session's ring: ten minutes a model, in memory only, gone when the plugin closes.
import { afterEach, expect, it } from "vitest";
import { type Mounted, mountLive } from "./live-harness.js";

let mounted: Mounted | undefined;
afterEach(() => mounted?.close());

it("the ring holds ten minutes per model and closing frees it", { timeout: 60_000 }, async () => {
  mounted = await mountLive({ seconds: 5 });
  const { begin, bridge, clock, live, pass, starts } = mounted;
  await begin();
  const keys = live.latest()?.models.map((m) => m.key) ?? [];
  expect(keys).toHaveLength(2);
  const kept = () => bridge.calls.filter((c) => ["fs.write", "store.set"].includes(c.method));
  const before = kept().length;

  await pass(15 * 60_000, 5000);
  expect(starts.length).toBe(181);
  for (const key of keys) {
    const points = live.points(key);
    // One every five seconds over the last ten minutes, both ends in.
    expect(points).toHaveLength(121);
    expect(points[0]?.at).toBe(clock.now() - 10 * 60_000);
    expect(points.at(-1)?.at).toBe(clock.now());
    expect(points.at(-1)?.readings.contextSize).toHaveProperty("value");
  }

  live.close();
  for (const key of keys) expect(live.points(key)).toEqual([]);
  expect(live.latest()).toBeUndefined();
  expect(clock.pending()).toBe(0);
  const taken = bridge.calls.length;
  await pass(60_000, 5000);
  expect(bridge.calls.length).toBe(taken);
  expect(kept().length).toBe(before);
  for (const { params } of kept())
    expect(JSON.stringify(params)).not.toMatch(/llama\.cpp \/|\/api\/ps|\/usr\/|\/bin\/ps/);
});
