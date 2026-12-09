// The built-in commands whose effect cannot be taken back wait for the person when an agent runs
// them (ADR 0078): their manifests mark them irreversible. A command that sends, publishes, rewrites
// history or starts what a file describes belongs here; one that only shows, reads or can be undone
// with the same app does not. And no app that answers the person's questions offers a command
// to agents (the core refuses agents those commands anyway).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface Command {
  id: string;
  agent?: boolean;
  irreversible?: boolean;
  readOnly?: boolean;
  risk?: string;
}
interface Manifest {
  id: string;
  permissions?: Array<{ permission: string }>;
  contributes?: { commands?: Command[] };
}

const root = join(__dirname, "../..");
const manifests: Manifest[] = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    try {
      return [JSON.parse(readFileSync(join(root, entry.name, "app.json"), "utf8")) as Manifest];
    } catch {
      return [];
    }
  });
const commands = new Map(
  manifests.flatMap((m) => (m.contributes?.commands ?? []).map((c) => [c.id, c] as const)),
);

const HELD = [
  "endue.browser.click",
  "endue.chat.send",
  "endue.chat.edit",
  "endue.chat.delete",
  "endue.mail.send",
  "endue.mail.rsvp",
  "endue.git.commit",
  "endue.git.pull",
  "endue.git.checkout",
  "endue.git.restore-patch",
  "endue.git.push",
  "endue.git-studio.commit",
  "endue.git-studio.pull",
  "endue.git-studio.branch",
  "endue.git-studio.switch",
  "endue.git-studio.push",
  "endue.docker.shell",
  "endue.docker.run",
  "endue.docker.up",
  "endue.docker.compose-start",
  "endue.docker.compose-restart",
  "endue.docker-studio.compose",
  "endue.docker-studio.run",
  "endue.terminal.run",
  "endue.terminal.send",
  "endue.local-agents.work",
  "endue.api-studio.send",
  "endue.api-studio.run",
];

// What a held command risks (ADR 0463): Eris's default level lets `local` ones run without a card.
const RISKS = new Set(["local", "send", "destructive", "runs"]);
// What leaves the desk or runs code is never local: these still wait at the default level.
const NEVER_LOCAL = [
  "endue.chat.send",
  "endue.mail.send",
  "endue.git.push",
  "endue.git-studio.push",
  "endue.terminal.run",
  "endue.terminal.send",
  "endue.local-agents.work",
  "endue.docker.run",
  "endue.api-studio.send",
];

describe("commands that cannot be taken back", () => {
  it.each(HELD)("%s waits for the person when an agent runs it", (id) => {
    const command = commands.get(id);
    expect(command, `${id} is declared`).toBeDefined();
    expect(command?.irreversible).toBe(true);
  });

  it("every one says what it risks, so Eris's approval level can tell (ADR 0463)", () => {
    const unsaid = [...commands.values()]
      .filter((c) => c.irreversible && !RISKS.has(c.risk ?? ""))
      .map((c) => c.id);
    expect(unsaid).toEqual([]);
  });

  it.each(NEVER_LOCAL)("%s is not local: it still waits at the default level", (id) => {
    expect(commands.get(id)?.risk).toMatch(/^(send|destructive|runs)$/);
  });

  it("no app that answers the person's questions offers agents a command", () => {
    const askers = manifests.filter((m) =>
      (m.permissions ?? []).some((p) => p.permission === "perm:manage"),
    );
    expect(askers.map((m) => m.id)).toContain("endue.permissions");
    for (const asker of askers)
      expect(
        (asker.contributes?.commands ?? []).filter((c) => c.agent).map((c) => c.id),
        asker.id,
      ).toEqual([]);
  });
});
