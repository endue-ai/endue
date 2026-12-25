// The commands an app Eris makes declares (#1999, ADR 0947): read with a reason she can act on,
// limited in count and size, and written as `<app id>.<name>` agent tools with a description and
// nothing the desk would act on for the app.
import { describe, expect, it } from "vitest";
import { COMMANDS, contributionsOf, readCommands, withCommands } from "./made-commands";

const add = { name: "add-task", title: "Add a task" };

describe("the commands of an app Eris makes", () => {
  it("are none when left out, and keep what each gives", () => {
    expect(readCommands(undefined)).toBeUndefined();
    expect(readCommands(null)).toBeUndefined();
    expect(readCommands([])).toEqual([]);
    const args = { type: "object", properties: { text: { type: "string" } } };
    expect(
      readCommands([
        { ...add, description: "  Adds one.  ", args },
        { name: "clear", title: "할 일 비우기" },
      ]),
    ).toEqual([
      { name: "add-task", title: "Add a task", description: "Adds one.", args },
      { name: "clear", title: "할 일 비우기" },
    ]);
  });

  it("say what to change when one is not a command she can declare", () => {
    const bad: Array<[unknown, RegExp]> = [
      [{ commands: add }, /a list of/],
      [[add, add], /add-task is declared twice/],
      [["add"], /Command 1: give \{ name, title \}/],
      [[{ title: "Add" }], /Command 1: name is lowercase/],
      [[{ name: "Add Task", title: "Add" }], /name is lowercase/],
      [[{ name: "local.todo.add", title: "Add" }], /name is lowercase/],
      [[{ name: "-add", title: "Add" }], /name is lowercase/],
      [[{ name: "추가", title: "Add" }], /name is lowercase/],
      [[{ name: "add" }], /Command 1: title is what the palette shows/],
      [[{ name: "add", title: "   " }], /title is what the palette shows/],
      [[{ name: "add", title: 3 }], /title must be text/],
      [[add, { name: "b", title: "B", args: { type: "string" } }], /Command 2: args is a JSON/],
      [[{ ...add, args: [] }], /args is a JSON Schema object/],
    ];
    for (const [value, said] of bad) expect(() => readCommands(value)).toThrow(said);
  });

  it("are limited in count and in the size of each part, at the edge and one past it", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `c${i}`, title: "C" }));
    expect(readCommands(many(COMMANDS.most))).toHaveLength(COMMANDS.most);
    expect(() => readCommands(many(COMMANDS.most + 1))).toThrow(/at most 12 commands/);
    const name = `a${"b".repeat(COMMANDS.name - 1)}`;
    expect(readCommands([{ name, title: "T" }])?.[0]?.name).toBe(name);
    expect(() => readCommands([{ name: `${name}c`, title: "T" }])).toThrow(/longer than 40/);
    const title = "가".repeat(COMMANDS.title);
    expect(readCommands([{ name: "a", title }])?.[0]?.title).toBe(title);
    expect(() => readCommands([{ name: "a", title: `${title}가` }])).toThrow(/longer than 60/);
    const description = "d".repeat(COMMANDS.description + 1);
    expect(() => readCommands([{ ...add, description }])).toThrow(/longer than 400/);
    const big = { type: "object", description: "x".repeat(COMMANDS.args) };
    expect(() => readCommands([{ ...add, args: big }])).toThrow(/longer than 4000/);
  });

  it("become the app's own agent tools, described, with no alias, undo or read-only mark", () => {
    const args = { type: "object", properties: { text: { type: "string" } } };
    const made = contributionsOf("local.todo", [
      { name: "add-task", title: "Add a task", description: "Adds a task.", args },
      { name: "clear", title: "Clear" },
    ]);
    expect(made).toEqual([
      {
        id: "local.todo.add-task",
        title: "Add a task",
        agent: true,
        description: "Adds a task.",
        args,
      },
      { id: "local.todo.clear", title: "Clear", agent: true, description: "Clear" },
    ]);
    for (const command of made) {
      expect(command).not.toHaveProperty("runs");
      expect(command).not.toHaveProperty("undo");
      expect(command).not.toHaveProperty("readOnly");
    }
  });

  it("replace what a manifest declared, and none takes them away", () => {
    const manifest = {
      id: "local.todo",
      version: "0.1.2",
      kind: "ui" as const,
      contributes: { commands: contributionsOf("local.todo", [add]) },
    };
    const clear = contributionsOf("local.todo", [{ name: "clear", title: "Clear" }]);
    expect(withCommands(manifest, clear).contributes).toEqual({ commands: clear });
    const none = withCommands(manifest, []);
    expect(none).not.toHaveProperty("contributes");
    expect(none).toMatchObject({ id: "local.todo", version: "0.1.2" });
  });
});
