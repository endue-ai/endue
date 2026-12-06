// desk.cli.install (ADR 0446): put the endue command this package carries on PATH, so a terminal
// can run `endue` after the app was installed by dragging it, from a .deb or from an installer run
// with --no-cli. The shell runs the packaged activator (`cli_install`, `cli_install.rs`); a notice
// says what it changed or why it changed nothing. It edits the person's own shell set-up, so only
// the person runs it: another caller (an app, an agent) is refused.

import type { Lang } from "./updates";
import { words } from "./words";

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Who runs a command: another caller by id, or the person when absent. */
interface From {
  caller?: string;
}

export interface CliCommandHost {
  lang: Lang;
  commands: {
    define(
      id: string,
      spec: {
        title: string;
        keywords: string[];
        owner: string;
        run(args: unknown, from?: From): Promise<unknown>;
      },
    ): () => void;
  };
  notify(input: { caller: string; title: string; body?: string; level?: "info" | "warning" }): void;
  invoke: Invoke;
}

export const CLI_INSTALL = "desk.cli.install";

/** What the shell's activator said: its message, or nothing readable. */
function said(answer: unknown): string {
  if (typeof answer === "object" && answer !== null && "message" in answer) {
    const { message } = answer as { message: unknown };
    if (typeof message === "string") return message;
  }
  return "";
}

export function installCliCommand(host: CliCommandHost): () => void {
  const { lang } = host;
  return host.commands.define(CLI_INSTALL, {
    title: words(lang, "desk.cli.install"),
    keywords: ["cli", "terminal", "command line", "path", "shell", "endue", "터미널", "명령줄"],
    owner: "desk",
    run: async (_args, from) => {
      if (from?.caller) throw new Error(words(lang, "desk.cli.personOnly"));
      try {
        const answer = await host.invoke("cli_install");
        const body = said(answer);
        host.notify({
          caller: "desk",
          title: words(lang, "desk.cli.installed"),
          ...(body ? { body } : {}),
          level: "info",
        });
        return answer;
      } catch (error) {
        const body = error instanceof Error ? error.message : String(error);
        host.notify({
          caller: "desk",
          title: words(lang, "desk.cli.failed"),
          body,
          level: "warning",
        });
        throw error instanceof Error ? error : new Error(body);
      }
    },
  });
}
