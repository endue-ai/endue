// What a process's end does to the fixture's computer: its lines leave the programs' answers.
import type { Computer } from "./harness";

/** The lines of a `-F` answer of lsof without those of `pid`. */
const without = (text: string, pid: number) => {
  let skip = false;
  return text
    .split("\n")
    .filter((line) => {
      if (line.startsWith("p")) skip = line === `p${pid}`;
      // The end of the text stays, so what is added after it starts on a line of its own.
      return !skip || line === "";
    })
    .join("\n");
};

/** The process `pid` ends: it is no longer in the table and holds no port. */
export function end(machine: Computer, pid: number) {
  machine.processes = machine.processes
    .split("\n")
    .filter((line) => Number(line.trim().split(/\s+/)[0]) !== pid)
    .join("\n");
  machine.listeners = without(machine.listeners, pid);
  machine.folders = without(machine.folders, pid);
}
