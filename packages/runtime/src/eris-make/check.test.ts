// @vitest-environment jsdom
// After Eris makes, sketches or changes an app, she hears whether its page works (#1937): her tool
// waits a bounded time for the report of the page it opened and puts it in its result, with the
// tries she has left to fix it; past them, she is told to stop and tell the person plainly.
import { describe, expect, it } from "vitest";
import type { PageCheck } from "../apps-checks";
import { CHECK_MS, FIX_WINDOW_MS, FIXES } from "./check";
import { EDIT, MAKE, READ, REMOVE, SKETCH } from "./commands";
import { desk } from "./fixtures";

const BROKEN: PageCheck = {
  problems: [{ kind: "error", message: "Uncaught ReferenceError: total is not defined" }],
  blank: false,
};
const CLEAN: PageCheck = { problems: [], blank: false };
const BOARD = { name: "Board", html: "<p>one</p>" };

/** A desk whose pages report what `pages` says next, one report per window opened. */
function reporting(...pages: PageCheck[]) {
  return desk([], { opened: () => pages.shift() });
}

describe("Eris hears whether the page she made works", () => {
  it("make waits for its page's report and gives her its problems and the tries left", async () => {
    const d = reporting(BROKEN);
    const made = await d.run(MAKE, BOARD);
    expect(made).toMatchObject({
      app: "local.board",
      check: { checked: true, ok: false, problems: BROKEN.problems, blank: false, triesLeft: 2 },
    });
    const next = (made as { check: { next: string } }).check.next;
    expect(next).toContain(EDIT);
    expect(next).toContain(READ);
    expect(next).toMatch(/2 tries left/);
    expect(FIXES).toBe(2);
  });

  it("a clean page is said to work", async () => {
    const made = await reporting(CLEAN).run(MAKE, BOARD);
    expect(made).toMatchObject({ check: { checked: true, ok: true } });
  });

  it("a blank page is a problem, said in its own words", async () => {
    const made = await reporting({ problems: [], blank: true }).run(MAKE, BOARD);
    expect(made).toMatchObject({ check: { checked: true, ok: false, blank: true, triesLeft: 2 } });
    expect((made as { check: { next: string } }).check.next).toMatch(/shows nothing/);
  });

  it("the third report with problems in a row tells her to stop and tell the person plainly", async () => {
    const d = reporting(BROKEN, BROKEN, BROKEN, CLEAN, BROKEN);
    await d.run(MAKE, BOARD);
    const fix = (version: string, find: string, replace: string) =>
      d.run(EDIT, { app: "local.board", version, edits: [{ find, replace }] });
    const second = (await fix("0.1.0", "<p>one</p>", "<p>two</p>")) as {
      check: Record<string, unknown>;
    };
    expect(second.check).toMatchObject({ ok: false, triesLeft: 1 });
    expect(second.check.next).toMatch(/1 try left/);
    const third = (await fix("0.1.1", "<p>two</p>", "<p>three</p>")) as {
      check: Record<string, unknown>;
    };
    expect(third.check).toMatchObject({ ok: false, triesLeft: 0 });
    expect(third.check.next).toMatch(/tell the person plainly/);
    expect(third.check.next).not.toMatch(/tries? left/);
    // She is not refused a change the person asks for after that; a clean page starts again.
    const fourth = (await fix("0.1.2", "<p>three</p>", "<p>four</p>")) as {
      check: Record<string, unknown>;
    };
    expect(fourth.check).toMatchObject({ checked: true, ok: true });
    const fifth = (await fix("0.1.3", "<p>four</p>", "<p>five</p>")) as {
      check: Record<string, unknown>;
    };
    expect(fifth.check).toMatchObject({ ok: false, triesLeft: 2 });
  });

  it("ten quiet minutes start the count again", async () => {
    const d = reporting(BROKEN, BROKEN, BROKEN);
    await d.run(MAKE, BOARD);
    const edits = (find: string, replace: string) => [
      { find: `<p>${find}</p>`, replace: `<p>${replace}</p>` },
    ];
    await d.run(EDIT, { app: "local.board", version: "0.1.0", edits: edits("one", "two") });
    d.clock.now += FIX_WINDOW_MS + 1;
    const later = await d.run(EDIT, {
      app: "local.board",
      version: "0.1.1",
      edits: edits("two", "three"),
    });
    expect(later).toMatchObject({ check: { ok: false, triesLeft: 2 } });
  });

  it("a page that does not report in time was not checked, which is no failure", async () => {
    expect(CHECK_MS).toBe(5000);
    const d = desk([], { checkMs: 30 });
    const started = Date.now();
    const made = await d.run(MAKE, BOARD);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(made).toMatchObject({ app: "local.board", opened: true, check: { checked: false } });
    expect((made as { check: { why: string } }).check.why).toMatch(/did not report/);
    expect(d.listeners.size).toBe(0);
  });

  it("an app whose window did not open is not waited for", async () => {
    const d = desk([], { opens: false, checkMs: 60_000 });
    const made = await d.run(MAKE, BOARD);
    expect(made).toMatchObject({ opened: false, check: { checked: false } });
    expect((made as { check: { why: string } }).check.why).toMatch(/window did not open/);
    expect(d.listeners.size).toBe(0);
  });

  it("a report from another app is not hers", async () => {
    const d = desk([], { checkMs: 40 });
    const making = d.run(MAKE, BOARD);
    setTimeout(() => d.report("local.other", BROKEN), 5);
    expect(await making).toMatchObject({ check: { checked: false } });
  });

  it("a sketch, an edit and a version brought back are checked the same way", async () => {
    const d = reporting(BROKEN, CLEAN, BROKEN, CLEAN);
    const shown = (await d.run(SKETCH, { title: "Rain", html: "<p>rain</p>" })) as {
      sketch: string;
      check: unknown;
    };
    expect(shown.check).toMatchObject({ ok: false, triesLeft: 2 });
    const edited = await d.run(EDIT, {
      app: shown.sketch,
      version: "0.1.0",
      edits: [{ find: "<p>rain</p>", replace: "<p>sun</p>" }],
    });
    expect(edited).toMatchObject({ check: { checked: true, ok: true } });
    const back = await d.run(EDIT, { app: shown.sketch, restore: "0.1.0" });
    expect(back).toMatchObject({ restored: "0.1.0", check: { ok: false, triesLeft: 2 } });
    // Undo of a change brings a version back without opening a window: nothing to wait for.
    const undone = await d.run(REMOVE, {
      app: shown.sketch,
      undo: true,
      changed: true,
      version: "0.1.1",
    });
    expect(undone).not.toHaveProperty("check");
  });
});
