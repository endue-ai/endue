import { describe, expect, it } from "vitest";
import { CLI_INSTALL, type CliCommandHost, installCliCommand } from "./cli-command";

type Run = (args: unknown, from?: { caller?: string }) => Promise<unknown>;

function host(
  answer: () => Promise<unknown>,
  lang: CliCommandHost["lang"] = "en",
  chosen = "system",
) {
  const defined = new Map<string, { title: () => string; run: Run }>();
  const settings = { language: chosen };
  const notices: Array<{ title: string; body?: string; level?: string }> = [];
  const sent: string[] = [];
  const off = installCliCommand({
    lang,
    settings: {
      get: <T>(key: string, fallback: T) =>
        (key === "desk.language" ? settings.language : fallback) as T,
    },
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
  return { defined, notices, sent, off, settings };
}

describe("desk.cli.install", () => {
  it("asks the shell to put the packaged command on PATH and says what it changed", async () => {
    const message = "Linked endue and desk in ~/.local/bin and added it to PATH in ~/.zshenv.";
    const { defined, notices, sent, off } = host(async () => ({ message }));
    const command = defined.get(CLI_INSTALL);
    expect(command?.title()).toBe("Install the endue command in PATH");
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

  it("speaks the desk's language, not only the OS's, and follows a change", async () => {
    const { defined, notices, settings } = host(async () => ({ message: "" }), "ko", "en");
    const command = defined.get(CLI_INSTALL);
    expect(command?.title()).toBe("Install the endue command in PATH");
    settings.language = "system";
    expect(command?.title()).toBe("endue 명령을 PATH에 설치");
    await command?.run(undefined);
    expect(notices[0]?.title).toBe("터미널에서 endue 명령을 쓸 수 있습니다");
  });

  it("runs for the person in the palette, its surface's caller or its window's", async () => {
    const { defined, sent } = host(async () => ({ message: "endue and desk are ready." }));
    for (const caller of ["desk.palette", "palette"]) {
      await expect(defined.get(CLI_INSTALL)?.run(undefined, { caller })).resolves.toEqual({
        message: "endue and desk are ready.",
      });
    }
    expect(sent).toEqual(["cli_install", "cli_install"]);
  });

  it("leaves the person's shell set-up to the person: another caller is refused", async () => {
    const { defined, sent, notices } = host(async () => ({ message: "" }));
    for (const caller of ["endue.notes", "agent:eris", "cli"]) {
      await expect(defined.get(CLI_INSTALL)?.run(undefined, { caller })).rejects.toThrow(
        "Only you can install the endue command. Run it from the palette.",
      );
    }
    expect(sent).toEqual([]);
    expect(notices).toEqual([]);
  });
});
