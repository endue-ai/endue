// @vitest-environment jsdom
import { expect, it } from "vitest";
import { PROGRAMS } from "../ui/readers.js";
import { linux, macos } from "./fixtures";
import { $, computer, json, mount } from "./harness";

const declared = () => json("app.json").permissions[0].commands as string[];
const BOTH = ["endue.traffic.connections", "endue.traffic.destinations"];

/** Ten samples and both agent commands: the programs that ran, and every call of the bridge. */
async function watch(from: typeof macos, settings: Record<string, unknown>) {
  const window = await mount({ computer: computer(from), settings });
  await window.pass(19_000, 500);
  const answers = [];
  for (const id of BOTH) answers.push(await window.invoke(id));
  expect(window.samples()).toHaveLength(10);
  const reader = PROGRAMS[from.platform as "macos"];
  const read = window.spawned.filter(({ program }) => reader.includes(program));
  expect(read.length).toBeGreaterThanOrEqual(10);
  const text = $("main").textContent ?? "";
  window.close();
  return { ...{ spawned: window.spawned, calls: new Set(window.calls), read, text }, answers };
}

it("with lookup-names off nothing resolves a name and no net call is made", async () => {
  for (const from of [macos, linux])
    for (const settings of [{}, { "lookup-names": false }, { "lookup-names": "yes" }]) {
      const { spawned, calls, read, text, answers } = await watch(from, settings);
      for (const { program } of spawned) expect(declared()).toContain(program);
      for (const { args } of read) {
        expect(args).toContain("-n");
        expect(args).not.toContain("-r");
      }
      // The store keeps which networks each owner has reached, for the word New.
      expect([...calls].sort()).toEqual(["fs.list", "proc.spawn", "store.get", "store.set"]);
      expect(JSON.stringify(answers) + text).not.toContain("example.com");
    }
});

it("lookup-names on changes the reader's arguments and nothing else", async () => {
  for (const from of [macos, linux]) {
    const off = await watch(from, {});
    const on = await watch(from, { "lookup-names": true });
    const programs = (run: typeof off) => [...new Set(run.spawned.map(({ program }) => program))];
    expect(programs(on).sort()).toEqual(programs(off).sort());
    expect(on.calls).toEqual(off.calls);
    const named = on.read.filter(({ args }) => !args.includes("-n") || args.includes("-r"));
    expect(named.length).toBeGreaterThan(0);

    // Where a connection goes is still judged on its address, and a name is beside it.
    const [now, reached] = on.answers;
    const [before, earlier] = off.answers;
    const address = ({ remote, name, port }: Record<string, unknown>) => ({ remote, name, port });
    expect(now.connections.map(address)).toEqual(
      before.connections
        .map(address)
        .map((one: Record<string, unknown>) =>
          one.remote === "192.0.2.10" ? { ...one, name: "api.example.com" } : one,
        ),
    );
    expect(reached).toEqual(earlier);
    expect(on.text).toContain("api.example.com");
  }
});
