import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_VAR } from "./driver";

/**
 * The shells the desk opens from now on mark their prompt (OSC 133), as one with shell integration
 * does: the Terminal takes a shell that marks nothing for busy from its first line on, and the desk
 * asks before it closes a busy one or quits (ADR 0381).
 */
export function markPrompts(): void {
  const home = process.env[HOME_VAR];
  if (!home) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  const bash = `PROMPT_COMMAND='printf "\\e]133;A\\a"'\n`;
  writeFileSync(join(home, ".zshrc"), `precmd() { printf "\\e]133;A\\a" }\n`);
  for (const name of [".bashrc", ".bash_profile"]) writeFileSync(join(home, name), bash);
}
