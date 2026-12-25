// Her question about a command line (ADR 0892): what it is, what about it waits, and why she wants
// it; the number for what nothing takes back; a command too long to say is shown whole.
import type { ApprovalWait, ApprovalWork, PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { approvalLine, approvalTier, sends } from "../eris/ask-words";
import { workQuestion } from "./ask";

const held = (command: string, work: Partial<ApprovalWork> = {}): PermApprovalData => ({
  approvalId: "a-1",
  caller: "agent:eris",
  action: "proc.spawn",
  permission: { permission: "fs:work", folders: ["~/src/shop"], access: "edit" },
  target: command.split(" ")[0] ?? command,
  preview: { kind: "command", text: command },
  task: "turn-1",
  work: { turnId: "turn-1", folder: "~/src/shop", waits: ["outside"], ...work },
});

describe("her question about a command line", () => {
  it("names the line, the folder, what it reaches and why, and not that it cannot be undone", () => {
    const data = held("npm install", {
      hosts: ["registry.npmjs.org"],
      why: "The tests need the packages.",
    });
    expect(approvalLine("en", data, null)).toBe(
      "May I run “npm install” in shop? It connects to registry.npmjs.org. Why: The tests need the packages.",
    );
    expect(approvalLine("ko", data, null)).toBe(
      "shop에서 “npm install” 명령을 실행할까요? 연결하는 곳: registry.npmjs.org. 이유: The tests need the packages.",
    );
    expect(approvalTier(data)).toBe(2);
    expect(workQuestion("en", data)?.whole).toBeUndefined();
  });

  it("takes the number for what nothing takes back, whatever its words are", () => {
    const grave: ApprovalWait[] = ["deletes", "discards", "sends", "elevates", "system"];
    for (const wait of grave) expect(approvalTier(held("make x", { waits: [wait] }))).toBe(3);
    const mild: ApprovalWait[] = ["unconfined", "outside", "rule", "level"];
    for (const wait of mild)
      expect(approvalTier(held("delete-old --send", { waits: [wait] }))).toBe(2);
    expect(approvalTier(held("rm -rf build", { waits: ["deletes", "outside"] }))).toBe(3);
  });

  it("never counts a command down, also one that only sends", () => {
    expect(sends(held("mail send", { waits: ["sends"] }))).toBe(false);
  });

  it("says each thing that waits, the gravest first, and nothing for the person's own level", () => {
    const data = held("sudo ./clean.sh", {
      waits: ["elevates", "system", "deletes", "discards", "sends", "unconfined", "rule", "level"],
    });
    expect(approvalLine("en", data, null)).toBe(
      [
        "May I run “sudo ./clean.sh” in shop?",
        "It runs with administrator rights.",
        "It changes this computer, not only the folder.",
        "It deletes files or data.",
        "It throws away changes git has not kept.",
        "It sends or publishes something.",
        "It runs with all your rights, not kept to the folder.",
        "Your own rule says to ask.",
      ].join(" "),
    );
    expect(approvalLine("en", held("ls", { waits: ["level"] }), null)).toBe(
      "May I run “ls” in shop?",
    );
  });

  it("names what it changes and reads elsewhere, three of many, and this computer's ports in words", () => {
    const some = held("make", {
      hosts: ["localhost"],
      write: ["~/Library/Caches/pip"],
      read: ["~/.npmrc", ".env"],
    });
    expect(approvalLine("en", some, null)).toBe(
      "May I run “make” in shop? It connects to this computer’s own ports. " +
        "It changes ~/Library/Caches/pip. It reads ~/.npmrc and .env.",
    );
    const hosts = (count: number) =>
      approvalLine("en", held("x", { hosts: [..."abcdefgh"].slice(0, count) }), null);
    expect(hosts(4)).toContain("connects to a, b, c, and d.");
    expect(hosts(5)).toContain("connects to a, b, c, and 2 others.");
  });

  it("says the beginning of a long command, shows all of it, and says that it does", () => {
    const fits = "x".repeat(80);
    expect(workQuestion("en", held(fits))?.whole).toBeUndefined();
    const long = `echo ${"가".repeat(80)}`;
    const said = workQuestion("en", held(long, { waits: ["rule"], why: "To see it." }));
    expect(said?.whole).toEqual({
      line: `May I run “echo ${"가".repeat(75)}…” in shop? Your own rule says to ask. Why: To see it.`,
      text: long,
    });
    expect(said?.line).toBe(
      `May I run “echo ${"가".repeat(75)}…” in shop? That is only its beginning; ` +
        "all of it is on the desk’s screen. Your own rule says to ask. Why: To see it.",
    );
  });

  it("says a script's first line, and cuts no character in half", () => {
    const script = "cat > a.txt <<'EOF'\none\ntwo\nEOF\n";
    const said = workQuestion("en", held(script));
    expect(said?.line).toContain("“cat > a.txt <<'EOF'…”");
    expect(said?.whole?.text).toBe(script.trim());
    expect(workQuestion("en", held(`\n  ls\n`))?.line).toBe("May I run “ls” in shop?");
    // A line that goes on says so with the desk's own mark, and one that ends in it keeps it.
    expect(workQuestion("en", held("npm test \\\n  --watch"))?.line).toContain("“npm test…”");
    expect(workQuestion("en", held("echo \\"))?.line).toContain("“echo \\”");
    const faces = workQuestion("en", held("👩".repeat(81)))?.line ?? "";
    expect(faces).toContain(`“${"👩".repeat(80)}…”`);
  });

  it("is only for a command line of hers", () => {
    const { work: _work, ...spawn } = held("git push");
    expect(workQuestion("en", spawn)).toBeUndefined();
    expect(approvalLine("en", spawn, null)).toBe(
      "May I run a program: git push? It can’t be undone.",
    );
  });
});
