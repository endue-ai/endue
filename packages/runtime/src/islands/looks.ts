/**
 * Which of her calls only look (ADR 0802). A command that only reads (`readOnly`) looks, and so
 * does one that only moves what a window shows: going to a page, back and forward, scrolling,
 * finding, zooming. Any other call may have made or changed something where it went, so the
 * window it worked in holds a result and she does not close it herself (`spare.ts`). The second
 * kind is read from the command's last word, as apps name such commands alike. A word not listed
 * counts as making: a mistake leaves a window open, it never closes a result.
 */
const MOVES = new Set([
  "open",
  "go",
  "back",
  "forward",
  "reload",
  "stop",
  "scroll",
  "find",
  "zoom",
  "follow",
  "navigate-key",
]);

/** The registry's side of it: whether a command only reads. */
export interface Reads {
  readOnly?(id: string): boolean;
}

/** Whether a call of `command` only looks, as `commands` knows the command. */
export function looksOf(commands: Reads | undefined): (command: string) => boolean {
  return (command) =>
    commands?.readOnly?.(command) === true ||
    MOVES.has(command.slice(command.lastIndexOf(".") + 1));
}
