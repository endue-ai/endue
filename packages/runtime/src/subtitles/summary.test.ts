/**
 * Acceptance tests of #1735 (ADR 0832): the summary's to-dos. They are read from the brain's tool
 * call only: trimmed, on one line, without repeats, at most 10 of at most 200 characters, and none
 * from an answer that does not read. Nothing reaches Reminders without the person's yes, and a yes
 * saves them all in one batch.
 */
import { describe, expect, it } from "vitest";
import { saveTodos } from "../promise/todo";
import {
  LEAST_LINES,
  MAX_ITEM,
  MAX_TODOS,
  SUMMARY_TOOL,
  summaryOf,
  summaryPrompt,
  todoAsk,
  todosOf,
} from "./summary";

describe("the summary's to-dos", () => {
  it("are read from the tool's arguments, trimmed and without repeats", () => {
    const value = {
      summary: "We moved the launch.",
      decisions: ["Launch in May", "launch in may"],
      todos: ["  Send the deck\n to Ann ", "Send the deck to Ann", "", 42, "Book the room"],
    };
    expect(todosOf(value)).toEqual(["Send the deck to Ann", "Book the room"]);
    expect(summaryOf(value)).toEqual({
      summary: "We moved the launch.",
      decisions: ["Launch in May"],
      todos: ["Send the deck to Ann", "Book the room"],
    });
  });

  it("are at most 10, each at most 200 characters", () => {
    const many = Array.from({ length: 15 }, (_, i) => `Task ${i + 1}`);
    expect(todosOf({ todos: many })).toHaveLength(MAX_TODOS);
    const long = todosOf({ todos: ["x".repeat(500)] })[0] ?? "";
    expect([...long].length).toBe(MAX_ITEM);
    expect(long.endsWith("…")).toBe(true);
  });

  it("none come from an answer that does not read", () => {
    expect(todosOf(undefined)).toEqual([]);
    expect(todosOf({ todos: "Send the deck" })).toEqual([]);
    expect(todosOf("todos: send the deck")).toEqual([]);
    expect(summaryOf({ todos: ["Send the deck"] })).toBeUndefined();
    expect(summaryOf(null)).toBeUndefined();
    expect(SUMMARY_TOOL.schema).toMatchObject({ required: ["summary", "decisions", "todos"] });
  });

  it("the prompt holds the lines, translated where they were, and asks for the language", () => {
    expect(LEAST_LINES).toBe(3);
    const prompt = summaryPrompt(
      [{ heard: "On sort en mai.", text: "We ship in May." }, { heard: "Ann sends the deck." }],
      "en",
    );
    expect(prompt).toContain("Write in English.");
    expect(prompt).toContain("We ship in May. (On sort en mai.)");
    expect(prompt).toContain("Ann sends the deck.");
  });

  it("nothing reaches Reminders without a yes, and a yes saves them in one batch", async () => {
    const runs: Array<[string, unknown]> = [];
    const deps = {
      core: {
        call: (async (method: string) => {
          if (method === "perm.request") return { granted: true };
          return {
            items: [
              {
                kind: "task",
                status: "open",
                source: { connector: "desk.reminders" },
                raw: { listId: "list-1" },
              },
            ],
          };
        }) as never,
      },
      commands: {
        has: (id: string) => id === "desk.reminders.save",
        run: async (id: string, args?: unknown) => {
          runs.push([id, args]);
          return {};
        },
      },
      lang: () => "en" as const,
    };
    const todos = ["Send the deck to Ann", "Book the room"];
    const ask = todoAsk("call-1", "Shall I?", todos, (t) => saveTodos(deps, t));
    expect(ask).toMatchObject({ id: "held:call-1", kind: "held", tier: 2, line: "Shall I?" });
    await ask.no?.();
    expect(runs).toEqual([]);
    expect(await ask.yes?.()).toBe(true);
    expect(runs).toEqual([
      [
        "desk.reminders.save",
        {
          list: "list-1",
          changes: [
            { do: "add", title: "Send the deck to Ann" },
            { do: "add", title: "Book the room" },
          ],
        },
      ],
    ]);
  });
});
