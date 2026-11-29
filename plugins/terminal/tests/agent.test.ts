import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PluginManifest } from "../../../packages/bridge/src/index";
import { plainText, scrollbackLines } from "../ui/agent.js";
import { mount, scope } from "./harness";

const manifest = () =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../plugin.json"), "utf8")) as PluginManifest;

const output = (data: string, encoding: "utf8" | "base64" = "utf8") => ({
  event: "proc.output" as const,
  data: { procId: "p1", stream: "pty" as const, data, encoding },
});

describe("the terminal for agents (ADR 0088)", () => {
  it("lists the sessions with their program and which one is on screen", async () => {
    const { host } = await mount();
    const sessions = (await host.command("endue.terminal.sessions")) as Array<
      Record<string, unknown>
    >;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ session: "t-1", running: true, shown: true });
    expect(typeof sessions[0]?.command).toBe("string");
  });

  it("endue.terminal.sessions answers each running session's process id", async () => {
    const { host, settle } = await mount();
    const listed = async () =>
      (await host.command("endue.terminal.sessions")) as Array<Record<string, unknown>>;
    await host.command("endue.terminal.new");
    await settle();
    expect(await listed()).toMatchObject([
      { session: "t-1", running: true, pid: 1001 },
      { session: "t-2", running: true, pid: 1002 },
    ]);
    host.emit({ event: "proc.exit", data: { procId: "p1", code: 0 } });
    await settle();
    const [ended, going] = await listed();
    expect(ended).toMatchObject({ session: "t-1", running: false });
    expect(ended).not.toHaveProperty("pid");
    expect(going).toMatchObject({ session: "t-2", running: true, pid: 1002 });
    // A host that answers no process id lists none; a restart's program has its own.
    await host.command("endue.terminal.restart", { session: "t-1" });
    await settle();
    expect((await listed())[0]).toMatchObject({ running: true, pid: 1003 });
    const unknown = await mount({ handlers: { "proc.spawn": () => ({ procId: "p1" }) } });
    const [bare] = (await unknown.host.command("endue.terminal.sessions")) as object[];
    expect(bare).toMatchObject({ running: true });
    expect(bare).not.toHaveProperty("pid");

    const command = manifest().contributes?.commands?.find(
      (c) => c.id === "endue.terminal.sessions",
    );
    const result = command?.result as { items: { properties: Record<string, unknown> } };
    expect(result.items.properties.pid).toMatchObject({ type: "integer", minimum: 1 });
  });

  it("a reloaded terminal still answers the process id of the program it kept", async () => {
    const first = await mount();
    const second = await mount({ state: first.host.state });
    expect(second.params("proc.spawn")).toEqual([]);
    await expect(second.host.command("endue.terminal.sessions")).resolves.toMatchObject([
      { session: "t-1", running: true, pid: 1001 },
    ]);
  });

  it("answers what the program printed last, as plain text", async () => {
    const { host, settle } = await mount();
    host.emit(output("\x1b[1;32m~/repo\x1b[0m $ ls\r\n"));
    host.emit(output(btoa("a.txt  b.txt\r\n"), "base64"));
    host.emit(output("\x1b]0;title\x07progress 10%\rprogress 99%\r\n", "utf8"));
    await settle();
    const read = await host.command("endue.terminal.output", {});
    expect(read).toEqual({
      session: "t-1",
      text: "~/repo $ ls\na.txt  b.txt\nprogress 99%\n",
      truncated: false,
      running: true,
    });
    const tail = (await host.command("endue.terminal.output", { chars: 4 })) as { text: string };
    expect(tail).toMatchObject({ text: "99%\n", truncated: true });
    await expect(host.command("endue.terminal.output", { session: "t-9" })).rejects.toThrow(
      "No terminal t-9.",
    );
  });

  it("searches a named session and reports its current folder", async () => {
    const { host, app, settle } = await mount();
    app.osc("t-1", 7, "file://localhost/sample/project");
    host.emit(output("\x1b[32mConnected\x1b[0m to the worker\r\nWaiting\r\nconnected again\r\n"));
    await settle();
    await expect(host.command("endue.terminal.sessions")).resolves.toMatchObject([
      { cwd: "/sample/project" },
    ]);
    await expect(
      host.command("endue.terminal.find", { session: "t-1", text: "connected" }),
    ).resolves.toMatchObject({
      session: "t-1",
      matches: [
        { line: 1, text: "Connected to the worker" },
        { line: 3, text: "connected again" },
      ],
    });
  });

  it("types text into the program under the shell's scope, Enter unless asked not to", async () => {
    const { host, params, settle } = await mount();
    await host.command("endue.terminal.send", { text: "git status" });
    await host.command("endue.terminal.send", { session: "t-1", text: "q", enter: false });
    await settle();
    const writes = params("proc.write") as Array<{ data: string; scope: unknown }>;
    expect(writes.map((w) => w.data)).toEqual(["git status\r", "q"]);
    const shell = (writes[0]?.scope as { commands: string[] } | undefined)?.commands[0] ?? "";
    expect(writes[0]?.scope).toEqual(scope(shell));
    await expect(host.command("endue.terminal.send", {})).rejects.toThrow("Say what to type");
  });

  it("offers agents reads, actions and the two that run programs as irreversible", () => {
    const commands = manifest().contributes?.commands ?? [];
    const flags = Object.fromEntries(
      commands
        .filter((c) => c.agent)
        .map((c) => [c.id, c.readOnly ? "reads" : c.irreversible ? "irreversible" : "acts"]),
    );
    expect(flags).toEqual({
      "endue.terminal.new": "acts",
      "endue.terminal.focus": "acts",
      "endue.terminal.close": "acts",
      "endue.terminal.split": "acts",
      "endue.terminal.focus-pane": "acts",
      "endue.terminal.next": "acts",
      "endue.terminal.previous": "acts",
      "endue.terminal.find": "reads",
      "endue.terminal.clear": "acts",
      "endue.terminal.interrupt": "acts",
      "endue.terminal.restart": "acts",
      "endue.terminal.rename": "acts",
      "endue.terminal.run": "irreversible",
      "endue.terminal.sessions": "reads",
      "endue.terminal.output": "reads",
      "endue.terminal.send": "irreversible",
    });
  });

  it("keeps a line as its last carriage return left it", () => {
    expect(plainText([{ data: "50%\r100%\r\nok\r\n", encoding: "utf8" }])).toBe("100%\nok\n");
  });

  it("keeps the first row and content of a wrapped scrollback line", () => {
    const rows = [
      { text: "abc ", isWrapped: false },
      { text: "def ", isWrapped: true },
      { text: "next", isWrapped: false },
    ];
    expect([
      ...scrollbackLines({
        length: rows.length,
        getLine: (at) => {
          const row = rows[at];
          return (
            row && {
              isWrapped: row.isWrapped,
              translateToString: (trim) => (trim ? row.text.trimEnd() : row.text),
            }
          );
        },
      }),
    ]).toEqual([
      { line: 1, text: "abc def" },
      { line: 3, text: "next" },
    ]);
  });
});
