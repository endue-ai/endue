import { join } from "@endue-ai/owners/index.js";
import { describe, expect, it } from "vitest";
import { type Fixture, input, linux, macos } from "../../owners/tests/fixtures";
import { arrange, matching, reachOf, rowsOf, sorted } from "../ui/model.js";
import { createWords } from "../ui/words.js";
import { START, words } from "./harness";

const rows = (from: Fixture) => rowsOf(join(input(from)), from.platform);
const portsOf = (list: Array<{ port: number }>) => list.map(({ port }) => port);

/** A listener as the table is expected to say it: port, process, pid, owner, project and branch, reach. */
const said = (row: ReturnType<typeof rows>[number]) => [
  ...[row.port, row.process, row.pid, row.owner.kind],
  row.project ? `${row.project.name} ${row.project.branch}` : null,
  row.reach,
];

describe("rows", () => {
  it("shows one row per listener with its expected owner, project and branch", () => {
    expect(rows(macos).map(said)).toEqual([
      [8000, "python3", 621, "terminal", null, "network"],
      [5174, "node", 632, "agent", "app main", "local"],
      [5173, "node", 713, "agent", "app main", "local"],
      [8080, "Engine", 730, "container", null, "network"],
      [6379, "cache-server", 800, "unknown", null, "local"],
      [3000, "node", 810, "unknown", "app main", "network"],
      [9000, "sync-agent", 820, "unknown", null, "network"],
    ]);
    expect(rows(linux).map(said)).toEqual([
      [5173, "node", 1103, "agent", "app feature/login", "local"],
      [8000, "python3", 1301, "terminal", null, "network"],
      [8080, "port-forward", 1400, "container", null, "network"],
      [3000, "node", 1500, "unknown", "app main", "network"],
      [9000, "data-agent", 1502, "unknown", null, "network"],
      // Another user's sockets: the system names neither the process nor who owns it.
      [53, null, null, "unknown", null, "local"],
      [22, null, null, "unknown", null, "network"],
    ]);
    for (const from of [macos, linux]) {
      for (const row of rows(from)) {
        const expected = from.expected.find(({ pid }) => pid === row.pid);
        if (expected) expect(row.owner, `${row.pid}`).toEqual(expected.owner);
        expect(row.left?.rule, `${row.pid}`).toBe(expected?.left?.rule);
        expect(row.protocol).toBe("TCP");
      }
      expect(new Set(rows(from).map(({ id }) => id)).size).toBe(rows(from).length);
    }
  });

  it("says reach in words and never claims the internet", async () => {
    for (const address of ["127.0.0.1", "127.0.0.53", "::1", "::ffff:127.0.0.1"])
      expect(reachOf(address), address).toBe("local");
    for (const address of ["*", "192.168.0.4", "fe80::1", "10.0.0.2", "2001:db8::1"])
      expect(reachOf(address), address).toBe("network");
    const texts = {
      en: ["This computer only", "Your network"],
      ko: ["이 컴퓨터만", "내 네트워크"],
    };
    for (const [language, expected] of Object.entries(texts)) {
      const messages = await words(language);
      const say = createWords(messages);
      expect([say.reach("local"), say.reach("network")]).toEqual(expected);
      for (const row of rows(macos))
        expect(say.row(row, START)).not.toMatch(/internet|public|인터넷|공개/i);
    }
  });

  it("sorts by any column, groups by project or by owner, and filters", async () => {
    const say = createWords(await words());
    const all = rows(macos);
    const by = (column: string, down = false) => sorted(all, { by: column, down }, say);
    expect(portsOf(by("port"))).toEqual([3000, 5173, 5174, 6379, 8000, 8080, 9000]);
    expect(portsOf(by("port", true))).toEqual([9000, 8080, 8000, 6379, 5174, 5173, 3000]);
    expect(by("pid").map(({ pid }) => pid)).toEqual([621, 632, 713, 730, 800, 810, 820]);
    expect(by("memory", true)[0]?.process).toBe("Engine");
    // The youngest first: started at 8:30, and the day before.
    expect(portsOf(by("age")).slice(0, 1)).toEqual([5173]);
    expect(portsOf(by("age", true)).slice(0, 1)).toEqual([3000]);
    for (const column of ["protocol", "reach", "process", "owner", "project", "cpu", "command"])
      expect(portsOf(by(column)).sort(), column).toEqual(portsOf(all).sort());
    expect(
      by("reach")
        .map(({ reach }) => reach)
        .slice(0, 3),
    ).toEqual(["local", "local", "local"]);
    // Rows without a project come last either way.
    expect(by("project").at(-1)?.project).toBeNull();
    expect(by("project", true).at(-1)?.project).toBeNull();

    const groups = (group: "project" | "owner") =>
      arrange(by("port"), group, say).flatMap((one) =>
        one.group === undefined ? [] : [[one.group, one.count]],
      );
    expect(groups("project")).toEqual([
      ["app", 3],
      ["No project", 4],
    ]);
    expect(groups("owner")).toEqual([
      ["Agent", 2],
      ["Terminal tab", 1],
      ["Container", 1],
      ["Unknown", 3],
    ]);
    expect(arrange(by("port"), "none", say)).toHaveLength(all.length);

    const only = (filters: Parameters<typeof matching>[1]) =>
      portsOf(matching(by("port"), filters, say));
    expect(only({})).toHaveLength(7);
    expect(only({ owner: "container" })).toEqual([8080]);
    expect(only({ project: "app" })).toEqual([3000, 5173, 5174]);
    expect(only({ left: true })).toEqual([3000]);
    expect(only({ network: true })).toEqual([3000, 8000, 8080, 9000]);
    expect(only({ ports: [5173, 9000, 1] })).toEqual([5173, 9000]);
    expect(only({ text: "517" })).toEqual([5173, 5174]);
    expect(only({ text: "SHOP-web" })).toEqual([8080]);
    expect(only({ text: "main dev-server" })).toEqual([3000, 5173, 5174]);
    expect(only({ text: "python", owner: "agent" })).toEqual([]);
  });
});
