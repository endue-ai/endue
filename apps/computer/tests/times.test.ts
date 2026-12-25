// How long acts take, on the Computer page (ADR 0900): each kind by its plain name with how often it
// ran and how long it took, the most used first, in the desk's language; read again after each act.
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";
import { actName, timeRows, took } from "../ui/times.js";
import { mount, StubError } from "./harness";
import { say, sayIn } from "./say";

describe("the times", () => {
  it("are written as a person reads them", () => {
    expect([0, 7, 999, 1000, 1240, 61_000].map((ms) => took(ms, "en"))).toEqual([
      "0 ms",
      "7 ms",
      "999 ms",
      "1 sec",
      "1.2 sec",
      "61 sec",
    ]);
    expect(took(1240, "ko")).toBe("1.2초");
    expect(took(1240, "de")).toBe("1,2 Sek.");
  });

  it("list the acts that ran most first, each by its name", () => {
    const times = [
      { method: "computer.ax.set", count: 1, middle: 80, slow: 80 },
      { method: "computer.input.click", count: 12, middle: 140, slow: 2300 },
    ];
    expect(timeRows(times, say, "en")).toEqual([
      { name: "Click", count: "12 times", detail: "Usually 140 ms, 19 in 20 within 2.3 sec" },
      { name: "Fill a field", count: "1 time", detail: "Usually 80 ms, 19 in 20 within 80 ms" },
    ]);
    expect(timeRows([], say, "en")).toEqual([]);
    expect(times[0]?.method).toBe("computer.ax.set");
  });

  it("name every kind of act in every language, without the app's own name", () => {
    const acts = ["input.click", "input.type", "input.keys", "input.scroll", "input.move"];
    const more = ["input.drag", "ax.perform", "ax.set", "apps.launch", "apps.activate"];
    const rest = ["apps.hide", "apps.quit", "files.open", "pages.open", "windows.act", "do"];
    for (const language of LANGUAGES) {
      const t = sayIn(language);
      const names = [...acts, ...more, ...rest].map((act) => actName(`computer.${act}`, t));
      expect(new Set(names).size, `${language}: ${names}`).toBe(names.length);
      for (const name of names)
        expect(name, language).not.toMatch(/[:：]|^computer|^(times|command)\./);
    }
    // One the page does not know keeps the name it has.
    expect(actName("computer.volumes.eject", say)).toBe("computer.volumes.eject");
  });

  it("are read when the page opens and after each act, and a desk without them shows none", async () => {
    let count = 0;
    const answer = () => ({
      checks: [],
      apps: [],
      times: [{ method: "computer.input.click", count: ++count, middle: 9, slow: 9 }],
    });
    const { host, last } = await mount({ handlers: { "computer.check": answer } as never });
    expect(last().times[0]?.count).toBe(1);
    const act = { caller: "endue.computer", agent: "eris", action: "click left", app: "Notes" };
    host.emit({ event: "computer.activity", data: { ...act, state: "acting" } as never });
    await host.settle();
    expect(last().times[0]?.count).toBe(1);
    host.emit({ event: "computer.activity", data: { ...act, state: "done" } as never });
    for (let i = 0; i < 4; i++) await host.settle();
    expect(last().times[0]?.count).toBe(2);

    const older = () => {
      throw new StubError("invalid_params", "no timesOnly here");
    };
    const { last: none } = await mount({ handlers: { "computer.check": older } as never });
    expect(none()).toMatchObject({ state: "ready", times: [] });
  });
});
