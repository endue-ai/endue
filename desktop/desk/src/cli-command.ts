// desk.cli.install (ADR 0446): put the endue command this package carries on PATH, so a terminal
// can run `endue` after the app was installed by dragging it, from a .deb or from an installer run
// with --no-cli. The shell runs the packaged activator (`cli_install`, `cli_install.rs`); a notice
// says what it changed or why it changed nothing. It edits the person's own shell set-up, so only
// the person runs it, from the desk or its palette: another caller (an app, an agent) is refused.
// Its title and notices are in the desk's language (desk.language, ADR 0250), read when the
// runtime registers it again after a change and each time it runs.

import { resolveLanguage } from "@endue-ai/bridge";
import type { Lang } from "./updates";
import { words } from "./words";

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Who runs a command: another caller by id, or the person when absent. */
interface From {
  caller?: string;
}

export interface CliCommandHost {
  /** The OS's language: what desk.language's `system` reads as. */
  lang: Lang;
  /** The runtime's settings, which hold desk.language. */
  settings: { get<T>(key: string, fallback: T): T };
  commands: {
    define(
      id: string,
      spec: {
        title: () => string;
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

/**
 * The person's act in the palette: the desk's palette surface and the shell's palette window
 * (`desk_web::sender::PALETTE`), as `web_host/clipboard.rs` counts them.
 */
const PALETTES: ReadonlySet<string> = new Set(["desk.palette", "palette"]);

/** What the shell's activator said: its message, or nothing readable. */
function said(answer: unknown): string {
  if (typeof answer === "object" && answer !== null && "message" in answer) {
    const { message } = answer as { message: unknown };
    if (typeof message === "string") return message;
  }
  return "";
}

export function installCliCommand(host: CliCommandHost): () => void {
  const say = (key: string) =>
    words(resolveLanguage(host.settings.get<string>("desk.language", "system"), [host.lang]), key);
  return host.commands.define(CLI_INSTALL, {
    title: () => say("desk.cli.install"),
    keywords: ["cli", "terminal", "command line", "path", "shell", "endue", "터미널", "명령줄"],
    owner: "desk",
    run: async (_args, from) => {
      if (from?.caller && !PALETTES.has(from.caller)) {
        throw new Error(say("desk.cli.personOnly"));
      }
      try {
        const answer = await host.invoke("cli_install");
        const body = said(answer);
        host.notify({
          caller: "desk",
          title: say("desk.cli.installed"),
          ...(body ? { body } : {}),
          level: "info",
        });
        return answer;
      } catch (error) {
        const body = error instanceof Error ? error.message : String(error);
        host.notify({
          caller: "desk",
          title: say("desk.cli.failed"),
          body,
          level: "warning",
        });
        throw error instanceof Error ? error : new Error(body);
      }
    },
  });
}
