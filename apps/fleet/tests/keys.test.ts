// @vitest-environment jsdom
// Needs you is worked through from the keyboard (ADR 0542): each key runs a command Fleet
// contributes, so the palette offers the same with its title, and approving always goes through
// the approval's review in Permissions.
import { afterEach, describe, expect, it } from "vitest";
import { wireCommands } from "../ui/commands.js";
import { LOCAL, manifest, mount, pass, view } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

describe("Fleet's keys", () => {
  it("every action has its key and its command", async () => {
    const page = await mount();
    close = page.close;
    const board = view();
    const contributed = new Map(
      (manifest().contributes?.commands ?? []).map((command) => [command.id, command]),
    );
    const keys = new Map<string, string>([
      ...(board.actions ?? []).flatMap((action) =>
        action.key ? [[action.key, action.command] as const] : [],
      ),
      ...(board.keys ?? []).map((key) => [key.key, key.command] as const),
    ]);
    expect([...keys.keys()].sort()).toEqual(
      ["j", "k", "Enter", "a", "d", "i", "s", "x", "1", "2", "3", "4"].sort(),
    );
    for (const [key, id] of keys) {
      const command = contributed.get(id);
      expect(command, key).toBeDefined();
      expect(command?.title, key).toMatch(/^Fleet: /u);
      expect(command?.titleMessage, key).toBeTruthy();
    }

    const ran = () => page.calls.map(({ id, args }) => [id, args]);
    const on = async (id: string, key: string) => {
      page.element().focusEntry(id);
      page.press(key);
      await pass();
    };
    await on("w-old", "a");
    await on("w-old", "d");
    await on("w-ask", "Enter");
    await on("r-busy", "s");
    await on("d-pr", "x");
    expect(ran()).toEqual(
      expect.arrayContaining([
        ["endue.permissions.review", { approval: "ap-1" }],
        ["endue.permissions.deny", { approval: "ap-1" }],
        ["endue.terminal.focus", { process: "p-7" }],
        ["endue.permissions.cancel-run", { run: "r-busy", source: LOCAL }],
      ]),
    );
    expect(page.needs()).not.toContain("d-pr");
    // No key, and no call, approves: Review opens the approval in Permissions.
    expect(page.host.ran.map((call) => call.name).filter((name) => /approve/u.test(name))).toEqual(
      [],
    );

    await on("w-old", "j");
    expect((page.element() as unknown as { activeRow: { key: string } }).activeRow.key).toBe(
      "w-ask",
    );
    await on("w-ask", "k");
    expect((page.element() as unknown as { activeRow: { key: string } }).activeRow.key).toBe(
      "w-old",
    );
    for (const [key, type] of [
      ["2", "kanban"],
      ["3", "list"],
      ["4", "timeline"],
      ["1", "attention"],
    ] as const) {
      page.press(key);
      await pass();
      expect(page.element().getAttribute("type"), key).toBe(type);
    }
  });

  it("the person's commands refuse an agent and an MCP server", async () => {
    const handlers = new Map<string, (args: unknown, from: unknown) => unknown>();
    const entry = { id: "d-pr", status: "done" };
    wireCommands(
      { on: (id, handler) => handlers.set(id, handler as never), run: async () => ({}) },
      {
        entries: () => [entry],
        focused: () => entry,
        move: () => {},
        type: () => {},
        show: () => {},
        detail: () => {},
        seen: async () => {},
        attention: () => ({ waiting: 0, failed: 0, quiet: 0, unseen: 1, total: 1 }),
        remind: async () => {},
      },
    );
    for (const id of [
      "desk.fleet.open-run",
      "desk.fleet.review",
      "desk.fleet.deny",
      "desk.fleet.stop",
      "desk.fleet.dismiss",
      "desk.fleet.remind",
      "desk.fleet.next",
      "desk.fleet.previous",
      "desk.fleet.type",
    ])
      for (const caller of ["agent:eris", "mcp:tools"])
        await expect(
          (async () => handlers.get(id)?.({ run: "d-pr", type: "list" }, { caller }))(),
          `${id} ${caller}`,
        ).rejects.toThrow(/Only the person/u);
    expect(
      await handlers.get("desk.fleet.attention")?.(undefined, { caller: "agent:eris" }),
    ).toEqual({ waiting: 0, failed: 0, quiet: 0, unseen: 1, total: 1 });
  });
});
