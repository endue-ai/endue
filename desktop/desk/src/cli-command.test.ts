import { describe, expect, it } from "vitest";
import { CLI_INSTALL, type CliCommandHost, installCliCommand } from "./cli-command";

type Run = (args: unknown, from?: { caller?: string }) => Promise<unknown>;

function host(answer: () => Promise<unknown>, lang: CliCommandHost["lang"] = "en") {
  const defined = new Map<string, { title: string; run: Run }>();
  const notices: Array<{ title: string; body?: string; level?: string }> = [];
  const sent: string[] = [];
  const off = installCliCommand({
    lang,
    commands: {
      define: (id, spec) => {
        defined.set(id, spec);
        return () => defined.delete(id);
      },
    },
    notify: ({ title, body, level }) => notices.push({ title, body, level }),
    invoke: async (command) => {
      sent.push(command);
      return answer();
    },
  });
  return { defined, notices, sent, off };
}

describe("desk.cli.install", () => {
  it("asks the shell to put the packaged command on PATH and says what it changed", async () => {
    const message = "Linked endue and desk in ~/.local/bin and added it to PATH in ~/.zshenv.";
    const { defined, notices, sent, off } = host(async () => ({ message }));
    const command = defined.get(CLI_INSTALL);
    expect(command?.title).toBe("Install the endue command in PATH");
    await expect(command?.run(undefined)).resolves.toEqual({ message });
    expect(sent).toEqual(["cli_install"]);
    expect(notices).toEqual([
      { title: "The endue command is ready in your terminal", body: message, level: "info" },
    ]);
    off();
    expect(defined.size).toBe(0);
  });

  it("says why when the shell changed nothing", async () => {
    const why = "endue already resolves to /usr/local/bin/endue. Run it directly.";
    const { defined, notices } = host(async () => Promise.reject(new Error(why)), "ko");
    await expect(defined.get(CLI_INSTALL)?.run(undefined)).rejects.toThrow(why);
    expect(notices).toEqual([
      { title: "endue 명령을 설치하지 못했습니다", body: why, level: "warning" },
    ]);
  });

  it("leaves the person's shell set-up to the person: another caller is refused", async () => {
    const { defined, sent, notices } = host(async () => ({ message: "" }));
    await expect(
      defined.get(CLI_INSTALL)?.run(undefined, { caller: "endue.notes" }),
    ).rejects.toThrow("Only you can install the endue command. Run it from the palette.");
    expect(sent).toEqual([]);
    expect(notices).toEqual([]);
  });
});
