import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { coverage, rowsOf, tableOf } from "./coverage.mjs";

const root = "/desk";
const member = (name, at) => ({ id: name, name, manifest_path: `${root}/${at}/Cargo.toml` });
const metadata = {
  workspace_default_members: ["desk-wm", "desk-bridge", "desk-link", "app-native-wgpu"],
  packages: [
    member("desk-wm", "crates/desk-wm"),
    member("desk-bridge", "crates/desk-bridge"),
    member("desk-link", "crates/desk-link"),
    member("app-native-wgpu", "examples/app-native-wgpu"),
    // A member that is not a default one: `just check-shell` is its recipe.
    member("desk-shell", "desktop/desk/shell"),
  ],
};
const file = (path, count, covered) => ({
  filename: path.startsWith("/") ? path : `${root}/${path}`,
  summary: { lines: { count, covered } },
});
const report = {
  data: [
    {
      files: [
        file("crates/desk-wm/src/lib.rs", 80, 60),
        file("crates/desk-wm/src/edits/move.rs", 20, 20),
        file("crates/desk-bridge/src/lib.rs", 10, 1),
        file("examples/app-native-wgpu/src/main.rs", 30, 0),
        file("desktop/desk/shell/src/main.rs", 500, 0),
        // Not a crate's own code.
        file("crates/desk-bridge/src/generated.rs", 9000, 4000),
        file("crates/desk-wm/tests/edits.rs", 300, 300),
        file("crates/desk-wm/src/edits/tests.rs", 40, 40),
        file("crates/desk-wm/src/edits_tests.rs", 40, 40),
        file("crates/desk-wm/src/edits_test.rs", 40, 40),
        file("crates/desk-wm/src/tests/support.rs", 40, 40),
        file("crates/desk-wm/benches/edits.rs", 40, 40),
        file("crates/desk-wm/examples/desk.rs", 40, 40),
        file("crates/desk-wm/build.rs", 40, 40),
        file("target/coverage/debug/build/desk-wm/out/made.rs", 40, 40),
        file("/home/person/.cargo/registry/src/index/serde-1.0.0/src/lib.rs", 700, 3),
        file("/rustc/0123/library/core/src/option.rs", 700, 3),
      ],
    },
  ],
};

test("one row a default member, with its lines, the covered ones and the share", () => {
  assert.deepEqual(rowsOf(report, metadata), [
    { name: "app-native-wgpu", lines: 30, covered: 0 },
    { name: "desk-bridge", lines: 10, covered: 1 },
    { name: "desk-wm", lines: 100, covered: 80 },
    // Nothing of it was measured.
    { name: "desk-link", lines: 0, covered: 0 },
  ]);
  assert.equal(
    tableOf(rowsOf(report, metadata)),
    [
      "| Crate | Lines | Covered | Share |",
      "| --- | ---: | ---: | ---: |",
      "| app-native-wgpu | 30 | 0 | 0.0 % |",
      "| desk-bridge | 10 | 1 | 10.0 % |",
      "| desk-wm | 100 | 80 | 80.0 % |",
      "| desk-link | 0 | 0 | |",
      "| All | 140 | 81 | 57.9 % |",
      "",
    ].join("\n"),
  );
});

test("no generated file and no test file is in any row", () => {
  const lines = (files) => rowsOf({ data: [{ files }] }, metadata).map((row) => row.lines);
  const own = ["desk-wm", "desk-bridge"].map((name) => `crates/${name}/src/lib.rs`);
  for (const { filename, summary } of report.data[0].files) {
    const counted = lines([{ filename, summary }]).some((count) => count > 0);
    const expected = [
      ...own,
      "crates/desk-wm/src/edits/move.rs",
      "examples/app-native-wgpu/src/main.rs",
    ];
    assert.equal(counted, expected.map((path) => join(root, path)).includes(filename), filename);
  }
  // A crate whose name starts with another's keeps its own lines.
  assert.deepEqual(lines([file("crates/desk-wm-wasm/src/lib.rs", 5, 5)]), [0, 0, 0, 0]);
});

/** The recipe on a machine that answers these programs, and what it ran, printed and wrote. */
async function recipe({ tools = true, fails } = {}) {
  const did = { ran: [], printed: [], wrote: {} };
  const answers = {
    "rustc --print": "/toolchain\n",
    "rustc -vV": "rustc 1.99.0\nhost: aarch64-apple-darwin\n",
    "cargo metadata": JSON.stringify(metadata),
    "cargo test --no-run": [
      { reason: "compiler-artifact", executable: "/desk/target/coverage/debug/deps/desk_wm-1" },
      { reason: "compiler-artifact", executable: null },
      { reason: "compiler-artifact", executable: "/desk/target/coverage/debug/desk" },
      { reason: "build-finished", success: true },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
    "llvm-cov export": JSON.stringify(report),
  };
  did.code = await coverage({
    root,
    exists: () => tools,
    prepare: () => {},
    run(command, args) {
      const line = [command.split("/").at(-1), ...args].join(" ");
      did.ran.push(line);
      const found = Object.keys(answers).find((start) =>
        start.split(" ").every((word) => line.split(" ").includes(word)),
      );
      return { status: fails && line.includes(fails) ? 1 : 0, stdout: answers[found] ?? "" };
    },
    print: (text) => did.printed.push(text),
    write: (path, text) => {
      did.wrote[path] = text;
    },
  });
  return did;
}

test("a missing tool is named with the one command that installs it, and nothing runs", async () => {
  const { code, ran, printed, wrote } = await recipe({ tools: false });
  assert.equal(code, 1);
  assert.match(printed.join("\n"), /rustup component add llvm-tools\b/);
  assert.deepEqual(
    ran.filter((line) => !line.startsWith("rustc ")),
    [],
  );
  assert.deepEqual(wrote, {});
});

test("the table the recipe writes is the one it prints", async () => {
  const { code, ran, printed, wrote } = await recipe();
  assert.equal(code, 0);
  const table = tableOf(rowsOf(report, metadata));
  assert.equal(wrote["/desk/coverage/table.md"], table);
  assert.ok(printed.some((text) => text.includes(table)));
  // Every program the tests run is measured, and the report of each line goes beside the table.
  const html = ran.find((line) => line.startsWith("llvm-cov show"));
  for (const word of [
    "-format=html",
    "-output-dir=/desk/coverage/html",
    "/desk/target/coverage/debug/desk",
  ])
    assert.ok(html?.includes(word), `${word} in ${html}`);
});

test("a test that fails fails the recipe, and there is no table", async () => {
  const { code, printed, wrote } = await recipe({ fails: "test --all-targets" });
  assert.equal(code, 1);
  assert.match(printed.join("\n"), /tests failed/);
  assert.deepEqual(wrote, {});
});
