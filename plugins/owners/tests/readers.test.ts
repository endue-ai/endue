import { describe, expect, it } from "vitest";
import { join, PROGRAMS, READERS, readersFor } from "../lib/index.js";
import { type Fixture, input, linux, macos, proc } from "./fixtures";

/** Every process's fields, checked against its own line of the fixture, split on its columns. */
function table(from: Fixture) {
  const read = input(from).processes;
  const lines = from.processes.trimEnd().split("\n");
  expect(read).toHaveLength(lines.length);
  const months = "JanFebMarAprMayJunJulAugSepOctNovDec";
  for (const [at, line] of lines.entries()) {
    const [pid, ppid, pgid, session, tty, user, , month, day, time, year, cpu, rss, ...command] =
      line.trim().split(/\s+/);
    const on = String(months.indexOf(month ?? "") / 3 + 1).padStart(2, "0");
    expect(read[at], line).toMatchObject({
      ...{ pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), session: Number(session) },
      ...{ tty: tty?.startsWith("?") ? null : tty, user },
      ...{ started: `${year}-${on}-${day?.padStart(2, "0")}T${time}` },
      ...{ cpu: Number(cpu), rss: Number(rss) },
    });
    if (read[at]?.masked === 0) expect(read[at]?.command.split(/\s+/), line).toEqual(command);
  }
  return new Map(read.map((one) => [one.pid, one]));
}

describe("readers", () => {
  it("reads the macOS process table, working folders and listeners from the fixtures", () => {
    const processes = table(macos);
    expect(processes.get(712)).toEqual({
      ...{ pid: 712, ppid: 711, pgid: 712, session: 0, tty: "ttys001", user: "person" },
      ...{ started: "2026-11-29T08:21:10", cpu: 1.5, rss: 122880, command: "claude", masked: 0 },
    });
    expect(processes.get(601)?.command).toMatch(/ {2}Run the tests$/);
    expect(processes.get(800)).toMatchObject({
      ...{ command: "/usr/local/bin/cache-server --port 6379 --auth-token •••", masked: 1 },
    });
    const { folders, listeners } = input(macos);
    expect(folders).toHaveLength(22);
    expect(folders).toContainEqual({ pid: 604, folder: "/Users/person/work/app/packages/web" });
    expect(folders.some((one) => one.pid === 820)).toBe(false);
    // An IPv4 and an IPv6 bind of one port by one process are one listener, the wider bind.
    expect(listeners).toEqual([
      { pid: 621, address: "*", port: 8000 },
      { pid: 632, address: "127.0.0.1", port: 5174 },
      { pid: 713, address: "127.0.0.1", port: 5173 },
      { pid: 730, address: "*", port: 8080 },
      { pid: 800, address: "127.0.0.1", port: 6379 },
      { pid: 810, address: "*", port: 3000 },
      { pid: 820, address: "*", port: 9000 },
    ]);
  });

  it("reads the same from the Linux fixtures", () => {
    const processes = table(linux);
    expect(processes.get(1102)).toEqual({
      ...{ pid: 1102, ppid: 1101, pgid: 1102, session: 1101, tty: "pts/0", user: "person" },
      ...{ started: "2026-11-29T08:22:40", cpu: 1.6, rss: 118784, command: "codex", masked: 0 },
    });
    expect(processes.get(1502)?.command).toBe("/home/person/.local/bin/data-agent --token •••");
    const { folders, listeners } = input(linux);
    expect(folders).toHaveLength(17);
    expect(folders).toContainEqual({ pid: 1301, folder: "/home/person/public" });
    // A socket of another user's process names no process.
    expect(listeners).toEqual([
      { pid: null, address: "127.0.0.53", port: 53 },
      { pid: null, address: "*", port: 22 },
      { pid: 1301, address: "*", port: 8000 },
      { pid: 1103, address: "127.0.0.1", port: 5173 },
      { pid: 1400, address: "*", port: 8080 },
      { pid: 1500, address: "*", port: 3000 },
      { pid: 1502, address: "*", port: 9000 },
    ]);
  });

  it("each reader names its program by full path and its exact arguments", () => {
    const git = (folder: string) => [
      ...["-C", folder, "-c", "core.fsmonitor=false", "rev-parse", "--path-format=absolute"],
      ...["--show-toplevel", "--git-common-dir", "--abbrev-ref", "HEAD"],
    ];
    const mac = "pid=,ppid=,pgid=,sess=,tty=,user=,lstart=,pcpu=,rss=,command=";
    const gnu = "pid=,ppid=,pgid=,sid=,tty=,user:64=,lstart=,pcpu=,rss=,args=";
    expect(READERS.macos.processes.args()).toEqual(["-ww", "-o", mac, "-A"]);
    expect(READERS.macos.processes.args({ pids: [1, 22] })).toEqual([
      "-ww",
      "-o",
      mac,
      "-p",
      "1,22",
    ]);
    expect(READERS.macos.folders.args()).toEqual(["-a", "-nP", "-d", "cwd", "-Fn"]);
    expect(READERS.macos.folders.args({ pids: [1, 22] })).toEqual([
      ...["-a", "-nP", "-d", "cwd", "-Fn", "-p", "1,22"],
    ]);
    const tcp = ["-sTCP:LISTEN", "-Fpnt"];
    expect(READERS.macos.listeners.args()).toEqual(["-nP", "-iTCP", ...tcp]);
    expect(READERS.macos.listeners.args({ port: 3000 })).toEqual(["-nP", "-iTCP:3000", ...tcp]);
    expect(READERS.macos.tools.args()).toEqual(["-p"]);
    expect(READERS.linux.processes.args()).toEqual(["-ww", "-o", gnu, "-A"]);
    expect(READERS.linux.processes.args({ pids: [7] })).toEqual(["-ww", "-o", gnu, "-p", "7"]);
    expect(READERS.linux.folders.args({ pids: [1, 22] })).toEqual(["1", "22"]);
    expect(READERS.linux.listeners.args()).toEqual(["-H", "-l", "-t", "-n", "-p"]);
    expect(READERS.linux.listeners.args({ port: 3000 })).toEqual([
      ...["-H", "-l", "-t", "-n", "-p", "sport", "=", ":3000"],
    ]);
    for (const readers of [READERS.macos, READERS.linux])
      expect(readers.project.args({ folder: "/work/app" })).toEqual(git("/work/app"));

    expect(PROGRAMS).toEqual({
      macos: ["/bin/ps", "/usr/sbin/lsof", "/usr/bin/git", "/usr/bin/xcode-select"],
      linux: ["/usr/bin/ps", "/usr/bin/pwdx", "/usr/bin/ss", "/usr/bin/git"],
    });
    for (const [platform, readers] of Object.entries(READERS)) {
      const named = new Set(Object.values(readers).map((reader) => reader.program));
      expect([...named], platform).toEqual(PROGRAMS[platform as "macos" | "linux"]);
      for (const program of named) expect(program).not.toMatch(/\/(?:env|\w*sh)$/);
    }
  });

  it("a platform without a reader answers unsupported", () => {
    const { platform: _, ...sample } = input(macos);
    for (const platform of ["windows", "freebsd", "", undefined]) {
      expect(readersFor(platform)).toBe("unsupported");
      expect(join({ ...sample, platform })).toEqual({ unsupported: true });
      expect(join({ platform, user: "person", at: sample.at, processes: [proc(5, 1)] })).toEqual({
        unsupported: true,
      });
    }
    expect(readersFor("macos")).toBe(READERS.macos);
    expect(readersFor("linux")).toBe(READERS.linux);
  });
});
