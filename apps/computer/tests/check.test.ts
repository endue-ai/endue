// @vitest-environment jsdom
// "Check now" on the Computer page (ADR 0900): the page types into its own field and the core tries
// the rest; each row says what works, how long it took and what to do. Nothing is typed when the field
// does not have the keys, and letters that arrive late, wrong or never are told apart.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";
import { type Field, type Item, TYPED, typing, worded } from "../ui/check.js";
import { createView } from "../ui/view.js";
import { mount, StubError } from "./harness";
import { say, sayIn } from "./say";

/** A field, with the letters `arrive` puts in it after each wait. */
function field(keys = true) {
  const state = { value: "", shown: false };
  const it: Field = {
    show: () => {
      state.shown = true;
      return keys;
    },
    read: () => state.value,
    hide: () => {
      state.shown = false;
    },
  };
  return { state, field: it };
}

/** A clock that only its own waits move. */
function clock(each: (at: number) => void = () => {}) {
  let at = 0;
  return {
    now: () => at,
    wait: async (ms: number) => {
      at += ms;
      each(at);
    },
  };
}

describe("typing into the page's own field", () => {
  it("works once the letters are in it, however late, and the field goes away", async () => {
    const { state, field: own } = field();
    const late = clock((at) => {
      if (at >= 400) state.value = TYPED;
    });
    const sent: string[] = [];
    const done = await typing(own, async (text) => void sent.push(text), late);
    expect(sent).toEqual([TYPED]);
    expect(done).toEqual({ check: "typing", ok: true, ms: 400 });
    expect(state.shown).toBe(false);
  });

  it("types nothing when the field does not have the keys: they would go elsewhere", async () => {
    const { state, field: own } = field(false);
    const typed = () => expect.fail("typed into whatever has the keys");
    expect(await typing(own, typed, clock())).toEqual({ check: "typing", ok: false, ms: 0 });
    expect(state.shown).toBe(false);
  });

  it("does not pass when they never arrive, arrive changed, or are refused", async () => {
    const never = await typing(field().field, async () => {}, clock());
    expect(never.ok).toBe(false);
    expect(never.ms).toBeGreaterThanOrEqual(2000);
    const { state, field: own } = field();
    // An input method in the way: the letters came as other ones.
    const changed = clock(() => {
      state.value = "endue ghkrdls 123";
    });
    expect((await typing(own, async () => {}, changed)).ok).toBe(false);
    const refused = async () => {
      throw new Error("Accessibility is not allowed");
    };
    const { state: after, field: denied } = field();
    expect(await typing(denied, refused, clock())).toMatchObject({
      ok: false,
      error: "Accessibility is not allowed",
    });
    expect(after.shown).toBe(false);
  });
});

describe("the page's check", () => {
  const items: Item[] = [
    { check: "accessibility", ok: true, ms: 0 },
    { check: "pictures", ok: false, ms: 1240, error: "no display 3" },
    { check: "controls", ok: true, ms: 31, count: 48 },
  ];
  const times = [{ method: "computer.input.click", count: 2, middle: 120, slow: 300 }];
  const acts = { sent: 2, changed: 2, same: 0, keptBack: 0, failed: 0, asked: 1, allowed: 1 };
  const went = [{ app: "Safari", ...acts }];
  /** The core's side, typing into `state`'s field as the system would. */
  const answering = (state: { value: string }, checks = items) =>
    ({
      "computer.check": (p: { timesOnly?: boolean }) => ({
        checks: p.timesOnly ? [] : checks,
        times,
        apps: went,
      }),
      "computer.input.type": (p: { text: string }) => {
        state.value = p.text;
        return { summary: "type", events: 1 };
      },
    }) as never;

  it("tries typing first and then the rest, and says how many did not pass", async () => {
    const { state, field: own } = field();
    const { app, last, said, calls } = await mount({ handlers: answering(state), field: own });
    calls.length = 0;
    await app.page.check();
    expect(last().checking).toBe(false);
    expect(last().checks.map((c) => [c.check, c.ok])).toEqual([
      ["accessibility", true],
      ["pictures", false],
      ["controls", true],
      ["typing", true],
    ]);
    expect(last()).toMatchObject({ times, tally: went });
    expect(said.at(-1)).toBe("1 check did not pass. What to do is under it.");
  });

  it("says all is well when it is, and runs once however often it is pressed", async () => {
    const { state, field: own } = field();
    let runs = 0;
    const handlers = answering(state, [{ check: "displays", ok: true, ms: 1, count: 2 }]) as Record<
      string,
      (p: { timesOnly?: boolean }) => unknown
    >;
    const answer = handlers["computer.check"];
    handlers["computer.check"] = (p) => {
      if (!p.timesOnly) runs += 1;
      return answer?.(p);
    };
    const { app, said, last } = await mount({ handlers: handlers as never, field: own });
    await Promise.all([app.page.check(), app.page.check(), app.page.check()]);
    expect(runs).toBe(1);
    expect(last().checks).toHaveLength(2);
    expect(said.at(-1)).toBe(say("done.check"));
  });

  it("a check that cannot run is said, and can be tried again", async () => {
    const fails = (p: { timesOnly?: boolean }) => {
      if (p.timesOnly) return { checks: [], times: [], apps: [] };
      throw new StubError("unsupported", "computer use has no driver here");
    };
    const { app, last, said } = await mount({ handlers: { "computer.check": fails } as never });
    await app.page.check();
    expect(said.at(-1)).toContain("no driver");
    expect(last()).toMatchObject({ checking: false, checks: [] });
  });

  it("each row has its words in every language, with what to do only where it did not pass", () => {
    const names = ["displays", "pictures", "windows", "controls", "pointer", "typing"];
    for (const language of LANGUAGES) {
      const t = sayIn(language);
      const rows = ["accessibility", "screen-recording", ...names].flatMap((check) =>
        [true, false].map((ok) => ({ ok, row: worded({ check, ok, ms: 12 }, t, language) })),
      );
      for (const { ok, row } of rows) {
        expect(row.name, language).not.toMatch(/^(check|perm)\./);
        expect(row.detail === "", `${language} ${row.name}`).toBe(ok);
        expect(row.detail, language).not.toMatch(/check\./);
      }
      expect(new Set(rows.map(({ row }) => row.name)).size).toBe(8);
    }
    expect(worded(items[1] as Item, say, "en")).toEqual({
      name: "Pictures of the screen",
      detail: `${say("check.fixPictures")} The system said: no display 3`,
      state: "Does not work",
      took: "1.2 sec",
    });
    expect(worded(items[2] as Item, say, "en").detail).toBe("Found: 48");
    // A check this page does not know yet keeps its own name.
    expect(worded({ check: "camera", ok: false, ms: 3 }, say, "en")).toMatchObject({
      name: "camera",
      detail: "",
    });
  });
});

it("the page's field has the keys while it is typed into and is gone after", () => {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  const nothing = () => {};
  const actions = { ask: nothing, openSettings: nothing, stop: nothing, resume: nothing };
  const rest = { addApp: nothing, removeApp: nothing, refresh: nothing, keepTo: nothing };
  const picking = { find: nothing, close: nothing };
  const view = createView(document, { ...actions, ...rest, ...picking, check: nothing }, say);
  const input = document.getElementById("check-field") as HTMLInputElement;
  (document.getElementById("checking") as HTMLElement).hidden = false;
  expect(input.hidden).toBe(true);
  input.value = "left over";
  expect(view.field.show()).toBe(document.hasFocus());
  expect(document.activeElement).toBe(input);
  expect(view.field.read()).toBe("");
  input.value = TYPED;
  expect(view.field.read()).toBe(TYPED);
  view.field.hide();
  expect([input.hidden, input.value]).toEqual([true, ""]);
});
