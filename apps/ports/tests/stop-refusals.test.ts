// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, mount } from "./harness";
import { owned } from "./stopping";

/** A process of the fixture, what it is, and why it is not stopped. */
const REFUSED: Array<[pid: number, started: string, reason: string, words: RegExp]> = [
  [1, "2026-11-25T09:27:53", "init", /every other/],
  [88, "2026-11-25T09:27:58", "other-user", /another user/],
  [701, "2026-11-29T07:58:01", "other-user", /another user/],
  [402, "2026-11-25T09:28:10", "system", /system/],
  [510, "2026-11-29T08:00:02", "desk", /endue's own/],
];

describe("what Ports never stops", () => {
  it("a system process, another user's, init and the desk's own are refused in the model", async () => {
    const window = await mount();
    const { stops } = window.app;
    for (const [pid, started, reason, words] of REFUSED) {
      const agent = window.invoke("endue.ports.stop", { pid, started }, { caller: "agent:eris" });
      await expect(agent, String(pid)).rejects.toMatchObject({ code: reason });
      await expect(agent).rejects.toThrow(words);
      expect(stops.review, String(pid)).toBeNull();

      // The person's own stop is refused the same way, whatever the view offers.
      const outcome = await stops.open([{ pid, started }]);
      expect(outcome, String(pid)).toMatchObject({ refused: reason });
      expect(stops.review?.phase).toBe("refused");
      expect(stops.review?.entries).toEqual([]);
      expect($("#stop").textContent).toMatch(words);
      await expect(stops.confirm()).resolves.toMatchObject({ refused: reason });
      stops.cancel();
    }
    expect(window.signals).toEqual([]);
    expect(window.spawned.filter(({ read }) => read.startsWith("kill"))).toEqual([]);
    expect(owned(window)).toEqual([]);
    window.close();
  });
});
