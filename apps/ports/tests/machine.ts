// What a process's start and end do to the fixture's computer: its lines join or leave the programs'
// answers. And what lsof answers when it is asked of one port.
import type { Computer, listening } from "./harness";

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

/** A process starts: its lines join the programs' answers. */
export function take(machine: Computer, one: ReturnType<typeof listening>) {
  machine.processes += one.processes;
  machine.listeners += one.listeners;
  machine.folders += one.folders;
}

/** A `-F` answer of lsof with only what listens on `port`, as `lsof -iTCP:<port>` writes it. */
export function onPort(text: string, port: number) {
  const blocks = text.split(/^(?=p)/m).map((block) => {
    const [head = "", ...files] = block.split(/^(?=f)/m);
    const kept = files.filter((file) => file.trimEnd().endsWith(`:${port}`));
    return kept.length > 0 ? head + kept.join("") : "";
  });
  return blocks.join("");
}
