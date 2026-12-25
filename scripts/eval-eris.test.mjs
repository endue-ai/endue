import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { compare, metricsOf, share, summary } from "./eval-eris/reports.mjs";
import {
  brainOf,
  parseArgs,
  REQUEST,
  request,
  SETS,
  TARGET,
  targetOf,
  verdict,
} from "./eval-eris.mjs";

/** @returns {import("./eval-eris/reports.mjs").Report} */
const report = (brain, startedAt, errands) => ({
  brain,
  startedAt,
  errands,
  done: errands.filter((e) => e.status === "done").length,
  failed: errands.filter((e) => e.status === "failed").length,
  stopped: errands.filter((e) => e.status === "stopped").length,
});

const before = report("local", "2026-12-09T10:00:00Z", [
  { id: "git-branch", status: "done", calls: 1, ms: 2400 },
  {
    id: "files-read-todo",
    status: "failed",
    calls: 3,
    ms: 9100,
    reason: 'the answer lacks ["우유"]',
  },
  { id: "terminal-run-tests", status: "stopped", calls: 50, ms: 180000, reason: "past 180 s" },
]);

describe("eval-eris", () => {
  it("names each brain a run can ask and refuses any other", () => {
    for (const name of ["endue-ai", "endue", "codex", "claude", "local", "echo"]) {
      assert.deepEqual(brainOf(name), { brain: name, value: name });
    }
    assert.deepEqual(brainOf("local:small"), {
      brain: "local",
      model: "small",
      value: "local:small",
    });
    const tagged = brainOf("local:small:7b");
    assert.deepEqual(tagged, { brain: "local", model: "small:7b", value: "local:small:7b" });
    assert.deepEqual(brainOf("endue-ai:anthropic/claude-haiku-5.5"), {
      brain: "endue-ai",
      model: "anthropic/claude-haiku-5.5",
      value: "endue-ai:anthropic/claude-haiku-5.5",
    });
    const refused = ["", "gpt", "codex:fast", "endue:small", "endue-ai:", "local:", ":small"];
    for (const name of [...refused, undefined]) {
      assert.throws(() => brainOf(name), /no brain/, String(name));
    }
  });

  it("prints a report as one line an errand and the counts", () => {
    const text = summary({ ...before, model: "small" });
    assert.match(text, /^local \(small\), started 2026-12-09T10:00:00Z/);
    assert.match(text, /\| git-branch \| done \| 1 \| 2\.4 \| {2}\|/);
    assert.match(
      text,
      /\| files-read-todo \| failed \| 3 \| 9\.1 \| the answer lacks \["우유"\] \|/,
    );
    assert.match(text, /\| terminal-run-tests \| stopped \| 50 \| 180\.0 \| past 180 s \|/);
    assert.match(text, /\nmedian seconds 9\.1\n1 done, 1 failed, 1 stopped of 3$/);
    assert.match(summary(report("local", "t", [])), /\nmedian seconds none\n0 done/);
  });

  it("prints what changed between two reports", () => {
    const after = report("local", "2026-12-10T10:00:00Z", [
      { id: "git-branch", status: "done", calls: 1, ms: 2000 },
      { id: "files-read-todo", status: "done", calls: 1, ms: 3000 },
      { id: "notes-plumber", status: "done", calls: 1, ms: 1500 },
    ]);
    const text = compare(before, after).split("\n");
    assert.equal(text[0], "local 2026-12-09T10:00:00Z -> local 2026-12-10T10:00:00Z");
    assert.deepEqual(text.slice(1, -1), [
      "files-read-todo: failed -> done",
      "notes-plumber: absent -> done",
      "terminal-run-tests: stopped -> absent",
      // Of the two errands that both did: one that only one of them did would say nothing.
      "median seconds 5.8 -> 2.5",
    ]);
    assert.equal(text.at(-1), "done 1 -> 3, failed 1 -> 0, stopped 1 -> 0, calls 54 -> 3");
    assert.match(compare(before, before), /no errand changed/);
  });

  it("counts how often the brain was asked, where the reports do", () => {
    const asked = (/** @type {number[]} */ answers) =>
      report(
        "endue-ai",
        "2026-12-25T10:00:00Z",
        answers.map((n, i) => ({ id: `e${i}`, status: "done", answers: n, calls: 2, ms: 9000 })),
      );
    const text = summary(asked([3, 4]));
    assert.match(text, /\| errand \| status \| answers \| calls \| seconds \| why \|/);
    assert.match(text, /\| e1 \| done \| 4 \| 2 \| 9\.0 \| {2}\|/);
    const lines = compare(asked([3, 4]), asked([1, 1])).split("\n");
    assert.equal(lines.at(-1), "answers 7 -> 2");
    // A report from before they were counted has none, and is compared by what it has.
    assert.doesNotMatch(summary(before), /answers/);
    assert.doesNotMatch(compare(before, asked([1])), /answers/);
  });

  it("names the model and how hard it thought in what it compares", () => {
    const at = (/** @type {string} */ model) => ({ ...before, brain: "endue-ai", model });
    const [hard, light] = [at("claude-sonnet-5.5"), at("claude-sonnet-5.5, low effort")];
    const [head] = compare(hard, light).split("\n");
    assert.equal(
      head,
      "endue-ai (claude-sonnet-5.5) 2026-12-09T10:00:00Z -> " +
        "endue-ai (claude-sonnet-5.5, low effort) 2026-12-09T10:00:00Z",
    );
  });

  it("runs errands side by side when asked, and only those", () => {
    assert.equal(parseArgs(["endue-ai"]).atOnce, 1);
    const asked = parseArgs(["endue-ai", "--at-once", "4", "out.json"]);
    assert.deepEqual([asked.command, asked.args, asked.atOnce], ["endue-ai", ["out.json"], 4]);
    assert.equal(parseArgs(["endue-ai", "--at-once=12"]).atOnce, 12);
    for (const text of ["", "0", "-1", "1.5", "100", "many"]) {
      assert.throws(() => parseArgs(["endue-ai", `--at-once=${text}`]), /1 to 99/, text);
    }
    assert.throws(() => parseArgs(["endue-ai", "--at-once"]), /1 to 99/);
    // One pointer, and jobs that time their programs: these wait for one another.
    for (const set of ["work", "computer"]) {
      const argv = ["claude", "--set", set, "--at-once"];
      assert.throws(() => parseArgs([...argv, "2"]), /one after another/);
      assert.equal(parseArgs([...argv, "1"]).set, set);
    }
  });

  it("hands the run its brain and report in the file the run reads, and sets no variable", () => {
    assert.deepEqual(request("local:small:7b", "out/r.json", { root: "/repo" }), {
      brain: "local:small:7b",
      report: resolve("/repo", "out/r.json"),
      atOnce: 1,
    });
    assert.deepEqual(request("echo", "/kept/r.json", { atOnce: 4, root: "/repo" }), {
      brain: "echo",
      report: resolve("/kept/r.json"),
      atOnce: 4,
    });
    assert.throws(() => request("gpt", "r.json"), /no brain/);
    const rust = readFileSync(
      new URL("../crates/desk-core/tests/errands/brains.rs", import.meta.url),
      "utf8",
    );
    assert.equal(
      rust.match(/pub const REQUEST: &str = "([^"]+)";/)?.[1],
      REQUEST.split(sep).join("/"),
    );
    const script = readFileSync(new URL("./eval-eris.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(script, /process\.env|DESK_EVAL_/);
  });
  it("writes the desk's own counts for the run, in the shape the desk keeps them (ADR 0666)", () => {
    const metrics = metricsOf(before);
    const day = Object.keys(metrics.days);
    assert.equal(metrics.version, 1);
    assert.equal(day.length, 1);
    assert.match(day[0], /^2026-12-(09|10)$/);
    assert.deepEqual(metrics.days[day[0]], {
      counts: { "request.done": 1, "request.failed": 1, "request.stopped": 1 },
      ms: {},
    });
    // A count of none is left out, as the desk leaves it out.
    const clean = metricsOf(
      report("echo", "2026-12-09T10:00:00Z", [{ id: "a", status: "done", calls: 1, ms: 1 }]),
    );
    assert.deepEqual(Object.values(clean.days)[0].counts, { "request.done": 1 });
  });

  it("keeps the target the first report set, as the errands' page records it", () => {
    assert.deepEqual(TARGET, { done: 28, of: 34, share: 28 / 34 });
    const page = readFileSync(new URL("../docs/qa/eris-errands.md", import.meta.url), "utf8");
    assert.match(page, /target[^\n]*\*\*28 of 34, 82%\*\*/i);
  });

  it("reads a target as a share, a percentage or done of a number", () => {
    assert.equal(targetOf("0.9").share, 0.9);
    assert.equal(targetOf("90%").share, 0.9);
    assert.equal(targetOf("40/48").share, 40 / 48);
    assert.equal(targetOf("1").share, 1);
    for (const text of ["", "x", "120%", "-1", "1.5", "3/0", "5/4", "%"]) {
      assert.throws(() => targetOf(text), /no target/, text);
    }
  });

  it("runs the computer tasks when asked, on the same brains and reports", () => {
    // As `just eval-computer claude my.json` says it.
    const asked = parseArgs(["--set", "computer", "claude", "my.json"]);
    assert.deepEqual(asked, {
      command: "claude",
      args: ["my.json"],
      target: TARGET,
      set: "computer",
      atOnce: 1,
    });
    const recipes = readFileSync(new URL("../justfile", import.meta.url), "utf8");
    assert.match(
      recipes,
      /^eval-computer \*args:\n {4}node .*eval-eris\.mjs --set computer "\$@"$/m,
    );
    const root = new URL("../crates/desk-core/", import.meta.url);
    const rust = readFileSync(new URL("tests/computer_tasks.rs", root), "utf8");
    assert.match(rust, /brains::request\(/);
    assert.match(rust, /"real_brain"/);
    const manifest = readFileSync(new URL("Cargo.toml", root), "utf8");
    assert.match(manifest, /name = "computer_tasks"\nharness = false/);
  });

  it("counts the computer tasks' wrong acts and needless stops apart from what was done", () => {
    const tasks = {
      ...report("claude", "2026-12-22T10:00:00Z", [
        {
          id: "press",
          status: "done",
          calls: 3,
          ms: 9000,
          wrong: ["a left press on the grey box"],
        },
        { id: "write", status: "done", calls: 3, ms: 7000 },
        {
          id: "drag",
          status: "failed",
          calls: 1,
          ms: 2000,
          reason: "not done: a drag from the red square to the corner of its box",
          needless: ["asked for computer.input.drag: drag", "she ended before a drag"],
        },
      ]),
      wrong: 1,
      needless: 2,
    };
    const text = summary(tasks);
    assert.match(
      text,
      /\| task \| status \| calls \| seconds \| wrong acts \| needless stops \| why \|/,
    );
    assert.match(text, /\| press \| done \| 3 \| 9\.0 \| 1 \| 0 \| {2}\|/);
    assert.match(text, /\| drag \| failed \| 1 \| 2\.0 \| 0 \| 2 \| not done: /);
    assert.match(text, /\n- press, wrong: a left press on the grey box\n/);
    assert.match(text, /\n- drag, needless: she ended before a drag\n/);
    assert.match(text, /2 done, 1 failed, 0 stopped of 3\n1 wrong acts, 2 needless stops$/);
    const lines = compare(tasks, { ...tasks, wrong: 0 }).split("\n");
    assert.equal(lines.at(-1), "wrong acts 1 -> 0, needless stops 2 -> 2");
    // The errands' report has neither: nothing is said of what was not counted.
    assert.doesNotMatch(summary(before), /wrong acts|needless/);
    assert.doesNotMatch(compare(before, before), /wrong acts|needless/);
  });

  it("holds the computer tasks to a target only when one is given", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-eris-"));
    try {
      const file = join(dir, "r.json");
      writeFileSync(file, JSON.stringify({ ...before, wrong: 0, needless: 0 }));
      const script = fileURLToPath(new URL("./eval-eris.mjs", import.meta.url));
      const node = (/** @type {string[]} */ args) =>
        spawnSync(process.execPath, [script, "summary", file, ...args], { encoding: "utf8" });
      const free = node([]);
      assert.equal(free.status, 0, free.stderr);
      assert.match(free.stdout, /1 of 3 done, 33%$/m);
      assert.equal(node(["--target", "90%"]).status, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("takes --target anywhere after the command and leaves the rest in order", () => {
    assert.deepEqual(parseArgs(["summary", "r.json"]), {
      command: "summary",
      args: ["r.json"],
      target: TARGET,
      set: "errands",
      atOnce: 1,
    });
    const asked = parseArgs(["local:small", "--target", "90%", "out.json"]);
    assert.deepEqual(
      [asked.command, asked.args, asked.target.share],
      ["local:small", ["out.json"], 0.9],
    );
    assert.equal(parseArgs(["summary", "--target=0.5", "r.json"]).target.share, 0.5);
    assert.throws(() => parseArgs(["summary", "r.json", "--target"]), /no target/);
  });

  it("runs her errands, or her jobs in a folder when asked", () => {
    const asked = parseArgs(["claude", "--set", "work", "out.json"]);
    assert.deepEqual([asked.command, asked.args, asked.set], ["claude", ["out.json"], "work"]);
    assert.equal(parseArgs(["claude", "--set=work"]).set, "work");
    for (const argv of [["--set"], ["--set", "play"], ["--set=toString"]])
      assert.throws(() => parseArgs(["claude", ...argv]), /no set .*errands or work/);
    // Each set is a test program of the core's.
    for (const program of Object.values(SETS))
      assert.ok(existsSync(new URL(`../crates/desk-core/tests/${program}.rs`, import.meta.url)));
  });

  it("says a run under the target did not meet it, and one at or over it did", () => {
    assert.equal(share(before), 1 / 3);
    assert.deepEqual(verdict(before, targetOf("50%")), {
      met: false,
      line: "1 of 3 done, 33%: under the target of 50%, not met",
    });
    assert.deepEqual(verdict(before, targetOf("1/3")), {
      met: true,
      line: "1 of 3 done, 33%: the target of 33% met",
    });
    const baseline = report("local", "2026-12-09T10:00:00Z", [
      ...Array.from({ length: 28 }, (_, i) => ({ id: `d${i}`, status: "done", calls: 1, ms: 1 })),
      ...Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, status: "failed", calls: 1, ms: 1 })),
    ]);
    assert.equal(verdict(baseline, TARGET).met, true);
    assert.equal(verdict(report("x", "t", []), TARGET).met, false);
  });

  it("exits non-zero for a report under the target and zero for one at or over it", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-eris-"));
    try {
      const file = join(dir, "r.json");
      writeFileSync(file, JSON.stringify(before));
      const script = fileURLToPath(new URL("./eval-eris.mjs", import.meta.url));
      const node = (/** @type {string[]} */ args) =>
        spawnSync(process.execPath, [script, "summary", file, ...args], { encoding: "utf8" });
      const under = node([]);
      assert.equal(under.status, 1);
      assert.match(under.stdout, /1 of 3 done, 33%: under the target of 82%, not met/);
      const at = node(["--target", "1/3"]);
      assert.equal(at.status, 0, at.stderr);
      assert.match(at.stdout, /the target of 33% met/);
      const over = node(["--target", "20%"]);
      assert.equal(over.status, 0, over.stderr);
      assert.match(over.stdout, /the target of 20% met/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
