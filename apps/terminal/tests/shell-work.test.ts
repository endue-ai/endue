import { describe, expect, it } from "vitest";
import { AGAIN_MAX_MS, AGAIN_MS, QUIET_MS } from "../ui/session-protection.js";
import { type Commands, mount } from "./harness";

// A shell works while a program runs in it. One that sends no prompt marks (a plain zsh) was taken
// to work from its first Enter on, for ever: every close asked about a program that was long over.
// The guess is now checked against the desk's list of processes once the output is quiet.

const row = (pid: number, parentPid: number, name: string) => ({ pid, parentPid, name });
/** A timer that runs what it is given at once, and has nothing to cancel. */
const atOnce = (_ms: number, run: () => void) => {
  run();
  return () => {};
};
/** The first terminal's program printed `data`. */
const printed = (data: string) => ({
  event: "proc.output" as const,
  data: { procId: "p1", stream: "pty" as const, encoding: "utf8" as const, data },
});
/** The first terminal's shell, as the harness numbers its programs. */
const SHELL = 1001;

/** A desk that lists processes, a timer the test runs by hand, and the app on both. */
async function terminal(commands: Commands = {}) {
  let rows = [row(1, 0, "endue-desk"), row(SHELL, 1, "zsh")];
  const timers: Array<{ ms: number; run(): void; cancelled: boolean }> = [];
  const later = (ms: number, run: () => void) => {
    const timer = { ms, run, cancelled: false };
    timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };
  const m = await mount({
    later,
    commands: { "desk.processes": () => ({ processes: rows }), ...commands },
  });
  const waiting = () => timers.filter((timer) => !timer.cancelled);
  return {
    ...m,
    /** The timers that still wait, by how long each was set for. */
    waits: () => waiting().map((timer) => timer.ms),
    /** Let the timer that waits run, as if its time had passed. */
    async pass() {
      const [timer] = waiting();
      if (!timer) throw new Error("no timer waits");
      timer.cancelled = true;
      timer.run();
      await m.settle();
    },
    under(...names: string[]) {
      rows = [
        rows[0],
        rows[1],
        ...names.map((name, i) => row(2000 + i, SHELL, name)),
      ] as typeof rows;
    },
    /** What the desk was last told of the terminal's buffer. */
    modified: () =>
      (m.ran("desk.buffers.update") as Array<{ modified: boolean }>).at(-1)?.modified ?? false,
  };
}

describe("a shell that sends no prompt marks", () => {
  it("works from the Enter that sends a line, and no longer once nothing runs under it", async () => {
    const t = await terminal();
    t.app.input("t-1", "l");
    t.app.input("t-1", "s");
    expect(t.waits()).toEqual([]);
    t.app.input("t-1", "\r");
    await t.settle();
    expect(t.modified()).toBe(true);
    expect(t.waits()).toEqual([QUIET_MS]);
    expect(t.ran("desk.processes")).toHaveLength(0);
    await t.pass();
    expect(t.ran("desk.processes")).toHaveLength(1);
    expect(t.modified()).toBe(false);
    expect(t.waits()).toEqual([]);
    // The close asks nothing: the shell is at its prompt.
    await t.host.command("endue.terminal.close", {});
    await t.settle();
    expect(t.ran("desk.palette.pick")).toHaveLength(0);
    expect(t.app.sessions()).toEqual([]);
  });

  it("output puts the look off until it is quiet", async () => {
    const t = await terminal();
    t.app.input("t-1", "make\r");
    for (let i = 0; i < 5; i++) {
      t.host.emit(printed(`line ${i}\n`));
    }
    await t.settle();
    // One look waits, the last one set; none ran while lines came.
    expect(t.waits()).toEqual([QUIET_MS]);
    expect(t.ran("desk.processes")).toHaveLength(0);
    await t.pass();
    expect(t.modified()).toBe(false);
  });

  it("a program that still runs is looked at again after a while, not at every pause", async () => {
    const t = await terminal();
    t.under("node");
    t.app.input("t-1", "npm run dev\r");
    await t.settle();
    await t.pass();
    expect(t.modified()).toBe(true);
    expect(t.waits()).toEqual([AGAIN_MS]);
    // It prints on: the look that waits is not put off, and no other is set.
    for (let i = 0; i < 20; i++) {
      t.host.emit(printed("ready\n"));
    }
    await t.settle();
    expect(t.waits()).toEqual([AGAIN_MS]);
    expect(t.ran("desk.processes")).toHaveLength(1);
    // Each look that still finds it waits twice as long as the last, and never more than a minute.
    const waited: number[] = [];
    for (let i = 0; i < 8; i++) {
      await t.pass();
      waited.push(...t.waits());
    }
    expect(waited).toEqual([10_000, 20_000, 40_000, 60_000, 60_000, 60_000, 60_000, 60_000]);
    expect(AGAIN_MAX_MS).toBe(60_000);
    expect(t.ran("desk.processes")).toHaveLength(9);
    // It ended: the next look finds the prompt.
    t.under();
    await t.pass();
    expect(t.modified()).toBe(false);
    expect(t.waits()).toEqual([]);
  });

  it("a new line starts the waits from the short one again", async () => {
    const t = await terminal();
    t.under("node");
    t.app.input("t-1", "npm run dev\r");
    await t.settle();
    await t.pass();
    await t.pass();
    await t.pass();
    expect(t.waits()).toEqual([20_000]);
    // Something typed into the program, and sent.
    t.app.input("t-1", "rs\r");
    await t.settle();
    expect(t.waits()).toEqual([QUIET_MS]);
    await t.pass();
    expect(t.waits()).toEqual([AGAIN_MS]);
  });

  it("a line sent while a look is under way starts the guess anew", async () => {
    let answer: ((value: unknown) => void) | undefined;
    const t = await terminal({
      "desk.processes": () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    t.app.input("t-1", "ls\r");
    await t.settle();
    const [first] = [t.waits()];
    expect(first).toEqual([QUIET_MS]);
    void t.pass();
    await t.settle();
    // The desk has not answered yet, and the person sends another line.
    t.app.input("t-1", "sleep 100\r");
    answer?.({ processes: [row(SHELL, 1, "zsh")] });
    await t.settle();
    // The late answer, of a moment before the line, changes nothing: the shell works.
    expect(t.modified()).toBe(true);
    expect(t.waits()).toEqual([QUIET_MS]);
  });
});

describe("closing and restarting ask how the shell stands now", () => {
  it("closes at once what was a guess and is over, before any look came", async () => {
    const t = await terminal();
    t.app.input("t-1", "ls\r");
    await t.settle();
    await t.host.command("endue.terminal.close", { force: true });
    await t.settle();
    expect(t.ran("desk.palette.pick")).toHaveLength(0);
    expect(t.app.sessions()).toEqual([]);
  });

  it("names the program that runs, and the answer in front keeps it running", async () => {
    const asked: Array<{ title: string; items: Array<{ id: string; label: string }> }> = [];
    const answers = ["cancel", "end"];
    const t = await terminal({
      "desk.palette.pick": (args) => {
        asked.push(args as (typeof asked)[number]);
        return answers.shift();
      },
    });
    t.under("npm", "gitstatusd");
    t.app.input("t-1", "npm run dev\r");
    await t.settle();
    await expect(t.host.command("endue.terminal.close", {})).rejects.toThrow(/running/);
    await t.host.command("endue.terminal.close", { force: true });
    await t.settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]?.title).toBe("npm is running in zsh. End it and close?");
    // Enter takes the first: the program is kept.
    expect(asked[0]?.items.map((item) => item.id)).toEqual(["cancel", "end"]);
    expect(asked[0]?.items[0]?.label).toBe("Keep it running");
    expect(t.app.sessions()).toHaveLength(1);
    expect(t.params("proc.kill")).toEqual([]);
    // Asked again and answered End: it goes.
    await t.host.command("endue.terminal.close", { force: true });
    await t.settle();
    expect(asked).toHaveLength(2);
    expect(t.app.sessions()).toEqual([]);
  });

  it("a restart is asked about the same way", async () => {
    const titles: string[] = [];
    const t = await terminal({
      "desk.palette.pick": (args) => {
        titles.push((args as { title: string }).title);
        return "cancel";
      },
    });
    t.under("vim");
    t.app.input("t-1", "vim notes.md\r");
    await t.settle();
    await t.host.command("endue.terminal.restart", { force: true });
    expect(titles).toEqual(["vim is running in zsh. End it and restart?"]);
    expect(t.params("proc.kill")).toEqual([]);
  });

  it("says it in Korean without a particle to choose", async () => {
    const titles: string[] = [];
    const rows = [row(SHELL, 1, "zsh"), row(2000, SHELL, "node")];
    const m = await mount({
      language: "ko",
      later: () => () => {},
      commands: {
        "desk.processes": () => ({ processes: rows }),
        "desk.palette.pick": (args) => {
          titles.push((args as { title: string }).title);
          return "cancel";
        },
      },
    });
    m.app.input("t-1", "node\r");
    await m.settle();
    await m.host.command("endue.terminal.close", { force: true });
    expect(titles).toEqual(["zsh에서 node 실행 중입니다. 종료하고 닫을까요?"]);
  });
});

describe("where the guess is not checked", () => {
  it("a shell that marks its prompt is believed, and no process is ever looked up", async () => {
    const t = await terminal();
    t.app.osc("t-1", 133, "A");
    t.app.input("t-1", "sleep 100\r");
    t.app.osc("t-1", 133, "C");
    await t.settle();
    expect(t.modified()).toBe(true);
    expect(t.waits()).toEqual([]);
    await expect(t.host.command("endue.terminal.close", {})).rejects.toThrow(/running/);
    t.app.osc("t-1", 133, "D;0");
    await t.settle();
    expect(t.modified()).toBe(false);
    expect(t.ran("desk.processes")).toHaveLength(0);
  });

  it("a mark that comes while a look waits ends the guess", async () => {
    const t = await terminal();
    t.app.input("t-1", "ls\r");
    await t.settle();
    expect(t.waits()).toEqual([QUIET_MS]);
    t.app.osc("t-1", 133, "D;0");
    await t.settle();
    expect(t.waits()).toEqual([]);
    expect(t.modified()).toBe(false);
  });

  it("a desk that cannot list processes leaves the shell working, as before", async () => {
    const m = await mount({ later: atOnce });
    m.app.input("t-1", "ls\r");
    await m.settle();
    expect(m.ran("desk.buffers.update")).toContainEqual({ id: "endue.terminal:1", modified: true });
    await expect(m.host.command("endue.terminal.close", {})).rejects.toThrow(/running/);
    // A list that is none (a newer desk's other shape) is the same as no list.
    const odd = await mount({
      later: atOnce,
      commands: { "desk.processes": () => ({ said: "nothing here" }) },
    });
    odd.app.input("t-1", "ls\r");
    await odd.settle();
    await expect(odd.host.command("endue.terminal.close", {})).rejects.toThrow(/running/);
  });

  it("a program started in a tab of its own is work for as long as it lives", async () => {
    const t = await terminal();
    const opened = (await t.host.command("endue.terminal.run", { command: "editor" })) as {
      session: string;
    };
    await expect(
      t.host.command("endue.terminal.close", { session: opened.session }),
    ).rejects.toThrow(/running/);
    expect(t.ran("desk.processes")).toHaveLength(0);
  });

  it("a shell that ended, or started again, is not looked at", async () => {
    const t = await terminal();
    t.app.input("t-1", "exit\r");
    await t.settle();
    expect(t.waits()).toEqual([QUIET_MS]);
    t.host.emit({ event: "proc.exit", data: { procId: "p1", code: 0 } });
    await t.settle();
    expect(t.waits()).toEqual([]);
    expect(t.modified()).toBe(false);
    expect(t.ran("desk.processes")).toHaveLength(0);
  });
});
