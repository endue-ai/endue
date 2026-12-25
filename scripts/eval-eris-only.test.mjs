// A run of some of Eris's errands (`--only`), what it is set beside, what it took in tokens, and what
// several runs of a new way to ask her lost (docs/qa/eris-errands.md, "Fewer errands, each paid for").

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { compare, lost, notDone, summary, tokensOf } from "./eval-eris/reports.mjs";
import { keptTo, parseArgs, REQUEST, request } from "./eval-eris.mjs";

/** @typedef {import("./eval-eris/reports.mjs").Outcome} Outcome */

/**
 * A report of errands, each `done` or not, with what else is said of it.
 * @param {Record<string, boolean | Partial<Outcome>>} errands
 * @param {Partial<import("./eval-eris/reports.mjs").Report>} [more]
 * @returns {import("./eval-eris/reports.mjs").Report}
 */
function report(errands, more = {}) {
  const all = Object.entries(errands).map(([id, of]) => {
    const said = typeof of === "boolean" ? { status: of ? "done" : "failed" } : of;
    return /** @type {Outcome} */ ({ id, status: "done", calls: 1, ms: 1000, ...said });
  });
  const count = (/** @type {string} */ status) => all.filter((e) => e.status === status).length;
  return {
    brain: "endue-ai",
    startedAt: "2026-12-25T10:00:00Z",
    errands: all,
    done: count("done"),
    failed: count("failed"),
    stopped: count("stopped"),
    ...more,
  };
}

const SCRIPT = fileURLToPath(new URL("./eval-eris.mjs", import.meta.url));
const node = (/** @type {string[]} */ ...args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

/** @type {string} */
let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "eval-eris-only-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Keep a report in a file of its own and name it. */
function kept(/** @type {string} */ name, /** @type {ReturnType<typeof report>} */ said) {
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(said));
  return file;
}

describe("a run of some errands", () => {
  it("is of those --only names, and of all where it is not said", () => {
    assert.equal("only" in parseArgs(["endue-ai"]), false);
    const asked = parseArgs(["endue-ai", "--only", "computer-*, persona-small-step", "r.json"]);
    assert.deepEqual(asked.only, ["computer-*", "persona-small-step"]);
    assert.deepEqual([asked.command, asked.args], ["endue-ai", ["r.json"]]);
    assert.deepEqual(parseArgs(["echo", "--only=git-branch"]).only, ["git-branch"]);
    // Any of the sets, not only the errands.
    assert.deepEqual(parseArgs(["echo", "--set=computer", "--only=press"]).only, ["press"]);
    for (const text of ["", " ", "a,", ",a", "a,,b"])
      assert.throws(() => parseArgs(["echo", `--only=${text}`]), /no errands/, text);
    assert.throws(() => parseArgs(["echo", "--only"]), /no errands/);
  });

  it("hands them to the run, where a report stands for what it has as not done", () => {
    const one = kept("one.json", report({ a: false, b: true, c: { status: "stopped" } }));
    const other = kept("other.json", report({ a: false, d: false, "파일-읽기": false }));
    assert.deepEqual(keptTo(["x-*", one, "b"]), ["x-*", "a", "c", "b"]);
    // Named twice, it is still asked once.
    assert.deepEqual(keptTo([one, other, "a"]), ["a", "c", "d", "파일-읽기"]);
    assert.deepEqual(keptTo([kept("clean.json", report({ a: true }))]), []);
    assert.deepEqual(notDone(report({})), []);
    assert.throws(() => keptTo([join(dir, "none.json")]), /ENOENT/);

    assert.deepEqual(request("echo", "/kept/r.json", { only: ["a", "x-*"] }), {
      brain: "echo",
      report: resolve("/kept/r.json"),
      atOnce: 1,
      only: ["a", "x-*"],
    });
    assert.equal("only" in request("echo", "r.json"), false);
  });

  it("asks nothing of the brain where all of them were done", () => {
    const clean = kept("all-done.json", report({ a: true, b: true }));
    const out = join(dir, "never.json");
    const ran = node("echo", out, "--only", clean);
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, /^nothing to run: all of them were done$/m);
    assert.equal(existsSync(out), false);
    assert.equal(existsSync(new URL(`../${REQUEST}`, import.meta.url)), false);
  });

  it("is held to a target only when one is given", () => {
    const some = kept("some.json", report({ a: true, b: false }, { only: ["a", "b"] }));
    const free = node("summary", some);
    assert.equal(free.status, 0, free.stderr);
    assert.match(free.stdout, /1 of 2 done, 50%$/m);
    assert.equal(node("summary", some, "--target", "90%").status, 1);
    assert.equal(node("summary", some, "--target", "1/2").status, 0);
  });

  it("is set beside another run by the errands of both alone", () => {
    const whole = report({ a: true, b: { ms: 3000 }, c: { ms: 90000 }, d: false });
    const some = report({ b: { ms: 2000 }, d: { calls: 4 } }, { only: ["b", "d"] });
    const lines = compare(whole, some).split("\n");
    assert.deepEqual(lines.slice(1), [
      "d: failed -> done",
      "median seconds 2.0 -> 1.5",
      "done 1 -> 2, failed 1 -> 0, stopped 0 -> 0, calls 2 -> 5",
    ]);
    // The other way round as well: what the run was of some of comes first.
    assert.equal(
      compare(some, whole).split("\n").at(-1),
      "done 2 -> 1, failed 0 -> 1, stopped 0 -> 0, calls 5 -> 2",
    );
    const apart = report({ x: true }, { only: ["x"] });
    assert.match(
      compare(whole, apart),
      /no errand changed\nmedian seconds none -> none\ndone 0 -> 0/,
    );
    // Two whole runs still say what only one of them had.
    assert.match(compare(whole, report({ a: true })), /b: done -> absent/);
  });

  it("counts the wrong acts and needless stops of the tasks in both alone", () => {
    const tasks = (/** @type {number} */ wrong, /** @type {number} */ needless) => ({
      wrong,
      needless,
    });
    const whole = report(
      { press: { wrong: ["one", "two"] }, drag: { wrong: ["three"], needless: ["a card"] } },
      tasks(3, 1),
    );
    const some = report({ drag: {} }, { ...tasks(0, 0), only: ["drag"] });
    assert.equal(
      compare(whole, some).split("\n").at(-1),
      "wrong acts 1 -> 0, needless stops 1 -> 0",
    );
  });
});

describe("what a run took", () => {
  const took = report({
    a: { tokens: { read: 41_000, cached: 40_000, wrote: 300 } },
    b: { tokens: { read: 1_200_500, cached: 0, wrote: 20 } },
    c: {},
  });

  it("is added up over the errands that say", () => {
    assert.deepEqual(tokensOf(took.errands), { read: 1_241_500, cached: 40_000, wrote: 320 });
    assert.equal(tokensOf(report({ a: true }).errands), undefined);
    assert.match(
      summary(took),
      /\ntokens read 1,241,500, 40,000 of them from the cache, written 320\n3 done/,
    );
    // A brain that says nothing of a cache, and one that does not count at all.
    const plain = report({ a: { tokens: { read: 900, wrote: 5 } } });
    assert.match(summary(plain), /\ntokens read 900, written 5\n/);
    assert.doesNotMatch(summary(report({ a: true })), /tokens/);
  });

  it("is compared over the errands of both, where both say", () => {
    const less = report({ a: { tokens: { read: 20_000, cached: 19_000, wrote: 100 } } });
    assert.match(compare(took, less), /\ntokens read 41,000 -> 20,000, written 300 -> 100$/);
    assert.doesNotMatch(compare(took, report({ a: true })), /tokens/);
  });
});

describe("what a new way to ask her lost", () => {
  it("is what the present way did twice and the new one, asked twice, never", () => {
    const [was, again] = [report({ a: true, b: true, c: true }), report({ a: true, b: true })];
    const is = report({ a: false, b: false, c: true });
    assert.deepEqual(lost([was, again], [is, report({ a: false, b: true })]), {
      gone: ["a"],
      open: [],
    });
    // Three of the present way's runs, one of them without it: it still did it twice.
    assert.deepEqual(lost([was, again, report({ a: false })], [is, is]).gone, ["a", "b"]);
  });

  it("is open where too few runs asked for it", () => {
    const [yes, no] = [report({ a: true }), report({ a: false })];
    // The new way was asked once.
    assert.deepEqual(lost([yes, yes], [no]), { gone: [], open: ["a"] });
    // The present way was asked once, or never.
    assert.deepEqual(lost([yes], [no, no]), { gone: [], open: ["a"] });
    assert.deepEqual(lost([], [no, no]), { gone: [], open: ["a"] });
    assert.deepEqual(lost([no], [no, no]), { gone: [], open: ["a"] });
  });

  it("is nothing where the present way did not do it twice either", () => {
    const [yes, no] = [report({ a: true }), report({ a: false })];
    const stopped = report({ a: { status: "stopped" } });
    for (const was of [
      [no, no],
      [yes, no],
      [no, stopped, yes],
    ])
      assert.deepEqual(lost(was, [no, no]), { gone: [], open: [] });
    // What the new way was never asked says nothing of it.
    assert.deepEqual(lost([yes, yes], []), { gone: [], open: [] });
    assert.deepEqual(lost([yes, yes], [report({})]), { gone: [], open: [] });
  });

  it("is printed, and fails the command", () => {
    const yes = kept("yes.json", report({ a: true, b: true }));
    const no = kept("no.json", report({ a: false, b: true }));
    const gone = node("lost", `${yes},${yes}`, `${no},${no}`);
    assert.deepEqual([gone.status, gone.stdout], [1, "lost: a\n"]);
    const open = node("lost", yes, no);
    assert.deepEqual([open.status, open.stdout], [1, "open, too few runs to tell: a\n"]);
    const none = node("lost", `${yes},${yes}`, `${no},${yes}`);
    assert.deepEqual([none.status, none.stdout], [0, "nothing is lost\n"]);
    for (const argv of [["lost"], ["lost", yes], ["lost", yes, no, no]]) {
      const refused = node(...argv);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /usage: .* lost <before,before> <after,after>/);
    }
  });
});

it("reads the names as the run does", () => {
  const rust = (/** @type {string} */ file) =>
    readFileSync(new URL(`../crates/desk-core/tests/${file}`, import.meta.url), "utf8");
  assert.match(rust("errands/brains.rs"), /only: Option<Vec<String>>/);
  // Every set that a run can be of goes by it.
  for (const file of ["errands.rs", "computer_tasks.rs", "work_jobs.rs"])
    assert.match(rust(file), /request\.of\(/, file);
});
