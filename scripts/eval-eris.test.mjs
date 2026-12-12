import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  brainOf,
  compare,
  metricsOf,
  parseArgs,
  REQUEST,
  request,
  share,
  summary,
  TARGET,
  targetOf,
  verdict,
} from "./eval-eris.mjs";

/** @returns {import("./eval-eris.mjs").Report} */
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
    for (const name of ["endue", "codex", "claude", "local", "echo"]) {
      assert.deepEqual(brainOf(name), { brain: name, value: name });
    }
    assert.deepEqual(brainOf("local:small"), {
      brain: "local",
      model: "small",
      value: "local:small",
    });
    const tagged = brainOf("local:small:7b");
    assert.deepEqual(tagged, { brain: "local", model: "small:7b", value: "local:small:7b" });
    for (const name of ["", "gpt", "codex:fast", "local:", ":small", undefined]) {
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
    assert.match(text, /1 done, 1 failed, 1 stopped of 3$/);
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
    ]);
    assert.equal(text.at(-1), "done 1 -> 3, failed 1 -> 0, stopped 1 -> 0, calls 54 -> 3");
    assert.match(compare(before, before), /no errand changed/);
  });
  it("hands the run its brain and report in the file the run reads, and sets no variable", () => {
    assert.deepEqual(request("local:small:7b", "out/r.json", "/repo"), {
      brain: "local:small:7b",
      report: resolve("/repo", "out/r.json"),
    });
    assert.deepEqual(request("echo", "/kept/r.json", "/repo"), {
      brain: "echo",
      report: resolve("/kept/r.json"),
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

  it("takes --target anywhere after the command and leaves the rest in order", () => {
    assert.deepEqual(parseArgs(["summary", "r.json"]), {
      command: "summary",
      args: ["r.json"],
      target: TARGET,
    });
    const asked = parseArgs(["local:small", "--target", "90%", "out.json"]);
    assert.deepEqual(
      [asked.command, asked.args, asked.target.share],
      ["local:small", ["out.json"], 0.9],
    );
    assert.equal(parseArgs(["summary", "--target=0.5", "r.json"]).target.share, 0.5);
    assert.throws(() => parseArgs(["summary", "r.json", "--target"]), /no target/);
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
