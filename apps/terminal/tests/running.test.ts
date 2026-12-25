import { describe, expect, it } from "vitest";
import { rowsOf, under } from "../ui/running.js";

// What runs under a terminal's shell, from the desk's list of its processes (desk.processes): the
// truth a shell without prompt marks was missing, so that every close asked about a program.

const row = (pid: number, parentPid: number, name: string) => ({ pid, parentPid, name });
const SHELL = 1001;

describe("the programs under a shell", () => {
  it("are none while the shell is at its prompt", () => {
    expect(under([row(1, 0, "endue-desk"), row(SHELL, 1, "zsh")], SHELL)).toEqual([]);
    expect(under([], SHELL)).toEqual([]);
    // Another terminal's program is no work of this one's.
    expect(under([row(SHELL, 1, "zsh"), row(1002, 1, "zsh"), row(40, 1002, "vim")], SHELL)).toEqual(
      [],
    );
  });

  it("are the ones it started and theirs, by name, nearest first", () => {
    const rows = [row(SHELL, 1, "zsh"), row(20, SHELL, "npm"), row(21, 20, "node")];
    expect(under(rows, SHELL)).toEqual(["npm", "node"]);
    expect(under([row(SHELL, 1, "zsh"), row(30, SHELL, "sleep")], SHELL)).toEqual(["sleep"]);
    // A job left in the background runs too.
    expect(
      under(
        [row(SHELL, 1, "bash"), row(31, SHELL, "ssh"), row(32, SHELL, "python3")],
        SHELL,
      ).sort(),
    ).toEqual(["python3", "ssh"]);
  });

  it("a shell in between is not named, and one with nothing under it is no work", () => {
    // sh -c "node server.js": the program is node.
    expect(under([row(SHELL, 1, "zsh"), row(50, SHELL, "sh"), row(51, 50, "node")], SHELL)).toEqual(
      ["node"],
    );
    // A shell the person started and left at its prompt, and a prompt theme's worker shells.
    expect(under([row(SHELL, 1, "zsh"), row(60, SHELL, "bash")], SHELL)).toEqual([]);
    expect(
      under([row(SHELL, 1, "zsh"), row(61, SHELL, "zsh"), row(62, SHELL, "zsh.exe")], SHELL),
    ).toEqual([]);
    // sudo keeps its shell: something runs.
    expect(
      under([row(SHELL, 1, "zsh"), row(70, SHELL, "sudo"), row(71, 70, "zsh")], SHELL),
    ).toEqual(["sudo"]);
  });

  it("a prompt theme's status daemon beside the shell is no work, whatever is under it", () => {
    const rows = [
      row(SHELL, 1, "zsh"),
      row(80, SHELL, "gitstatusd-darwin-arm64"),
      row(81, 80, "git"),
      row(82, SHELL, "GitStatusD"),
    ];
    expect(under(rows, SHELL)).toEqual([]);
    expect(under([...rows, row(83, SHELL, "vim")], SHELL)).toEqual(["vim"]);
  });

  it("holds against a list that loops, repeats or is very long", () => {
    // A process that is its own parent, two that are each other's, the same row twice.
    const odd = [
      row(SHELL, SHELL, "zsh"),
      row(90, 91, "a"),
      row(91, 90, "b"),
      row(92, SHELL, "top"),
      row(92, SHELL, "top"),
    ];
    expect(under(odd, SHELL)).toEqual(["top"]);
    expect(under([row(90, 91, "a"), row(91, 90, "b")], 90)).toEqual(["b"]);
    const many = Array.from({ length: 20_000 }, (_, i) =>
      row(2000 + i, i === 0 ? SHELL : 1999 + i, "p"),
    );
    expect(under(many, SHELL)).toHaveLength(20_000);
    // Korean and overlong names are names.
    const named = [
      row(SHELL, 1, "zsh"),
      row(95, SHELL, "한글 프로그램"),
      row(96, SHELL, "x".repeat(400)),
    ];
    expect(under(named, SHELL).sort()).toEqual(["x".repeat(400), "한글 프로그램"].sort());
  });
});

describe("the desk's answer", () => {
  it("is its rows where it is one, without the rows that are none", () => {
    const answer = {
      processes: [
        { pid: 1, parentPid: 0, name: "endue-desk", kind: "desk", rssBytes: 1 },
        { pid: 2.5, parentPid: 1, name: "half" },
        { pid: 3, parentPid: "1", name: "text" },
        { pid: 4, parentPid: 1 },
        null,
        "zsh",
      ],
    };
    expect(rowsOf(answer)).toEqual([
      { pid: 1, parentPid: 0, name: "endue-desk", kind: "desk", rssBytes: 1 },
    ]);
    expect(rowsOf({ processes: [] })).toEqual([]);
  });

  it("is nothing where the desk could not say", () => {
    for (const none of [undefined, null, "", 0, [], {}, { processes: "many" }, { said: "x" }]) {
      expect(rowsOf(none), JSON.stringify(none)).toBeUndefined();
    }
  });
});
