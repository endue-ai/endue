// The process table, from ps: the same columns in the same order on both platforms.
import { maskCommand } from "./mask.js";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** `Wed Nov 25 09:27:53 2026`; in another language, whatever stands before the CPU's decimal. */
const LSTART = /\S+\s+\S+\s+\d+\s+\d+:\d+:\d+\s+\d{4}|\S.*?(?=\s+\d+[.,]\d+\s)/;
/** pid, parent, group, session, terminal, user, start, CPU (from 100 on without a decimal), memory. */
const LINE = new RegExp(
  `^\\s*${"(\\d+)\\s+".repeat(4)}(\\S+)\\s+(\\S+)\\s+(${LSTART.source})\\s+(\\d+(?:[.,]\\d+)?)\\s+(\\d+)(?:\\s+(.*))?$`,
);
const STARTED = /^\S+\s+(\S+)\s+(\d+)\s+(\d+:\d+:\d+)\s+(\d{4})$/;

/**
 * When a process started, as `YYYY-MM-DDTHH:MM:SS` in the computer's own time. A date ps wrote in
 * another language stays as it is: it still tells two processes with one pid apart.
 */
function started(text) {
  const [, month = "", day = "", time, year] = STARTED.exec(text) ?? [];
  const at = MONTHS.indexOf(month);
  if (at < 0) return text;
  return `${year}-${String(at + 1).padStart(2, "0")}-${day.padStart(2, "0")}T${time}`;
}

/**
 * The processes ps lists, their command lines masked.
 * @param {string} text
 * @returns {import("./types.js").Process[]}
 */
export function parseProcesses(text) {
  return text.split("\n").flatMap((line) => {
    const found = LINE.exec(line);
    if (!found) return [];
    const [, pid, ppid, pgid, session, tty, user, lstart, cpu, rss, command = ""] =
      /** @type {any[]} */ (found);
    return [
      {
        ...{ pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), session: Number(session) },
        ...{ tty: tty.startsWith("?") ? null : tty, user, started: started(lstart) },
        ...{ cpu: Number(cpu.replace(",", ".")), rss: Number(rss), ...maskCommand(command) },
      },
    ];
  });
}
