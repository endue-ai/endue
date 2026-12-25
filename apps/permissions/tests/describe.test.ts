import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppInfo, Permission } from "../../../packages/bridge/src/index";
import {
  broadWarning,
  describeCaller,
  describePermission,
  durationLabel,
  fileManagerOf,
} from "../ui/describe.js";
import { appInfo } from "./harness";
import { say, sayIn } from "./say";

describe("permissions in words", () => {
  it("puts every permission and its scope in words", () => {
    const cases: Array<[Permission, string, string]> = [
      [
        { permission: "fs:read", paths: ["~/Notes/**", "/srv/shared"] },
        "Read files",
        "~/Notes/**, /srv/shared",
      ],
      [{ permission: "fs:write", paths: ["~/Notes/**"] }, "Write files", "~/Notes/**"],
      [{ permission: "proc:spawn", commands: ["git"] }, "Run programs", "git"],
      [
        { permission: "proc:spawn", commands: ["git", "npm"], pty: true },
        "Run programs",
        "git, npm, in a terminal",
      ],
      [
        { permission: "net:fetch", hosts: ["api.example.com"] },
        "Use the network",
        "api.example.com",
      ],
      [{ permission: "audio:capture" }, "Use the microphone", ""],
      [{ permission: "audio:capture", wakeWord: true }, "Use the microphone", "with the wake word"],
      [{ permission: "ui:surface" }, "Open its surfaces", ""],
      [{ permission: "ui:notify" }, "Show notifications", ""],
      [{ permission: "app:manage" }, "Manage apps", ""],
      [{ permission: "brain:converse" }, "Talk to the brain", ""],
      [{ permission: "cmd:invoke", ids: ["eris.*"] }, "Run commands", "eris.*"],
      [{ permission: "cmd:advise" }, "Hook into commands", ""],
      [
        { permission: "settings:read", keys: ["endue.eris/voice"] },
        "Read settings",
        "endue.eris/voice",
      ],
      [{ permission: "log:read" }, "Read the logs", ""],
      [
        { permission: "events:subscribe", names: ["perm.changed"] },
        "Watch desk events",
        "perm.changed",
      ],
      [{ permission: "perm:manage" }, "Manage permissions", ""],
    ];
    for (const [permission, label, scope] of cases) {
      expect(describePermission(permission, say), permission.permission).toEqual({ label, scope });
    }
    const unknown = { permission: "camera:capture" } as unknown as Permission;
    expect(describePermission(unknown, say)).toEqual({ label: "camera:capture", scope: "" });
  });

  it("puts every permission the bridge knows in words: none shows its id", () => {
    const bridge = readFileSync(
      join(import.meta.dirname, "../../../packages/bridge/src/generated.ts"),
      "utf8",
    );
    const ids = [
      ...new Set([...bridge.matchAll(/^\s+permission: "([a-z]+:[a-z]+)";$/gm)].map((m) => m[1])),
    ];
    expect(ids.length).toBeGreaterThan(35);
    const bare: Record<string, unknown> = {
      paths: [],
      folders: [],
      commands: [],
      hosts: [],
      ids: [],
      keys: [],
      names: [],
      groups: [],
    };
    for (const id of ids) {
      const { label } = describePermission(
        { ...bare, permission: id } as unknown as Permission,
        say,
      );
      expect(label, id).not.toBe(id);
      expect(label, id).not.toMatch(/^perm\./);
    }
  });

  it("says which folder Eris works in and whether she changes it (ADR 0892)", () => {
    const work = (access: "read" | "edit"): Permission => ({
      permission: "fs:work",
      folders: ["~/src/shop"],
      access,
    });
    expect(describePermission(work("read"), say).scope).toMatch(/^~\/src\/shop, /);
    expect(describePermission(work("edit"), say).label).toBe(
      describePermission(work("read"), say).label,
    );
    expect(describePermission(work("edit"), say).scope).not.toBe(
      describePermission(work("read"), say).scope,
    );
  });

  it("says what data:read, computer:see, computer:control and system:control reach", () => {
    const cases: Array<[Permission, string, string]> = [
      [{ permission: "data:read" }, "Read your items", "every item"],
      // Named by what it reads: a person is asked about their events, not about "items".
      [
        { permission: "data:read", kinds: ["record", "event"], sources: ["desk.agent-sessions"] },
        "Read your records, events",
        "from desk.agent-sessions",
      ],
      [{ permission: "data:read", kinds: ["event"] }, "Read your events", ""],
      [{ permission: "data:read", kinds: [] }, "Read your items", "every item"],
      [{ permission: "data:read", sources: ["mail.inbox"] }, "Read your items", "from mail.inbox"],
      // A kind the catalog does not know yet shows by its own name.
      [{ permission: "data:read", kinds: ["widget" as never] }, "Read your widget", ""],
      [{ permission: "computer:see" }, "See the screen", "every app"],
      [
        { permission: "computer:control", apps: ["com.apple.TextEdit"] },
        "Use the mouse and keyboard",
        "com.apple.TextEdit",
      ],
      [{ permission: "computer:control" }, "Use the mouse and keyboard", "every app"],
      [
        { permission: "system:control", groups: ["sound", "power"] },
        "Change the computer's settings",
        "sound, power",
      ],
      [{ permission: "memory:write" }, "Change Eris's memory", ""],
    ];
    for (const [permission, label, scope] of cases)
      expect(describePermission(permission, say), JSON.stringify(permission)).toEqual({
        label,
        scope,
      });
    const ko = sayIn("ko");
    expect(describePermission({ permission: "computer:control" }, ko).label).not.toMatch(
      /[a-z]:[a-z]/,
    );
    // The calendar and the mail as the desk asks for them, in each language's own order of words.
    const asked: Permission = { permission: "data:read", kinds: ["event"] };
    expect(describePermission(asked, ko)).toEqual({ label: "일정 읽기", scope: "" });
    expect(describePermission(asked, sayIn("ja")).label).toBe("予定の読み取り");
    expect(describePermission(asked, sayIn("de")).label).toBe("Ihre Termine lesen");
    expect(
      describePermission({ permission: "data:read", kinds: ["message", "event"] }, ko).label,
    ).toBe("메시지, 일정 읽기");
  });

  it("puts shell:open in words: links in the browser, files in the platform's file manager", () => {
    const links: Permission = { permission: "shell:open", schemes: ["https", "mailto"] };
    const files: Permission = { permission: "shell:open", paths: ["~/Downloads/**"] };
    const both: Permission = { permission: "shell:open", schemes: ["https"], paths: ["~/Desk/**"] };
    expect(describePermission(links, say, "Finder")).toEqual({
      label: "Open links (https, mailto) in your browser",
      scope: "",
    });
    expect(describePermission(files, say, "Finder")).toEqual({
      label: "Show files in Finder",
      scope: "~/Downloads/**",
    });
    expect(describePermission(files, say, "Explorer").label).toBe("Show files in Explorer");
    expect(describePermission(both, say, "the file manager")).toEqual({
      label: "Open links (https) in your browser and show files in the file manager",
      scope: "~/Desk/**",
    });
    expect(fileManagerOf("MacIntel", say)).toBe("Finder");
    expect(fileManagerOf("Win32", say)).toBe("Explorer");
    expect(fileManagerOf("Linux x86_64", say)).toBe("the file manager");
    expect(describePermission(files, say).label).toBe(
      `Show files in ${fileManagerOf(globalThis.navigator?.platform ?? "", say)}`,
    );
  });

  it("names the three durations", () => {
    expect(durationLabel("once", say)).toBe("Once");
    expect(durationLabel("session", say)).toBe("This session");
    expect(durationLabel("always", say)).toBe("Always");
  });
});

describe("broad requests", () => {
  it("warns about broad scopes", () => {
    const broad: Permission[] = [
      { permission: "proc:spawn", commands: ["git", "bash"] },
      { permission: "proc:spawn", commands: ["/usr/bin/python3"] },
      { permission: "proc:spawn", commands: ["C:/Windows/System32/cmd.exe"] },
      { permission: "net:fetch", hosts: ["api.example.com", "*.com"] },
      { permission: "fs:read", paths: ["/**"] },
      { permission: "fs:read", paths: ["~/**"] },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: ${home} is a literal path root
      { permission: "fs:write", paths: ["${home}"] },
      { permission: "fs:write", paths: ["C:/"] },
      { permission: "cmd:invoke", ids: ["*"] },
      { permission: "settings:read", keys: ["*/*"] },
      { permission: "perm:manage" },
    ];
    for (const permission of broad) {
      expect(broadWarning(permission, say), JSON.stringify(permission)).toMatch(/^It can .+\.$/);
    }
    expect(broadWarning({ permission: "proc:spawn", commands: ["bash"] }, say)).toBe(
      "It can run any program through bash.",
    );
    expect(broadWarning({ permission: "net:fetch", hosts: ["*.com"] }, say)).toBe(
      "It can reach every site under .com.",
    );
    expect(broadWarning({ permission: "fs:read", paths: ["~/**"] }, say)).toBe(
      "It can read every file in your home folder.",
    );
    expect(broadWarning({ permission: "fs:write", paths: ["/"] }, say)).toBe(
      "It can change every file on the disk.",
    );
  });

  it("net:connect: one port of one computer is narrow; every port, or a whole domain, is not", () => {
    expect(
      describePermission({ permission: "net:connect", hosts: ["studio.local:5900"] }, say),
    ).toEqual({
      label: "Connect to other computers",
      scope: "studio.local:5900",
    });
    expect(
      broadWarning({ permission: "net:connect", hosts: ["studio.local:5900"] }, say),
    ).toBeNull();
    expect(broadWarning({ permission: "net:connect", hosts: ["192.0.2.10"] }, say)).toBe(
      "It can connect to every port of 192.0.2.10.",
    );
    expect(broadWarning({ permission: "net:connect", hosts: ["*.example.com:5900"] }, say)).toBe(
      "It can connect to every computer under .example.com.",
    );
  });

  it("db:connect: one database server's port is narrow; every port or any computer is not", () => {
    const one = { permission: "db:connect" as const, hosts: ["db.example.test:5432"] };
    expect(describePermission(one, say)).toEqual({
      label: "Sign in to databases",
      scope: "db.example.test:5432",
    });
    expect(broadWarning(one, say)).toBeNull();
    expect(broadWarning({ permission: "db:connect", hosts: ["db.example.test"] }, say)).toBe(
      "It can sign in to databases on every port of db.example.test.",
    );
    expect(broadWarning({ permission: "db:connect", hosts: ["*.example.test:5432"] }, say)).toBe(
      "It can sign in to databases on every computer under .example.test.",
    );
    expect(broadWarning({ permission: "db:connect", hosts: ["*"] }, say)).toBe(
      "It can sign in to databases on any computer.",
    );
  });

  it("keeps narrow scopes calm", () => {
    const narrow: Permission[] = [
      { permission: "fs:read", paths: ["~/Notes/**"] },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: ${app} is a literal path root
      { permission: "fs:write", paths: ["${app}/cache/**"] },
      { permission: "proc:spawn", commands: ["git"], pty: true },
      { permission: "net:fetch", hosts: ["api.example.com", "*.example.com"] },
      { permission: "cmd:invoke", ids: ["eris.*"] },
      { permission: "settings:read", keys: ["endue.eris/*"] },
      { permission: "ui:notify" },
    ];
    for (const permission of narrow) {
      expect(broadWarning(permission, say), JSON.stringify(permission)).toBeNull();
    }
  });
});

describe("callers", () => {
  it("names callers and their kind", () => {
    const apps = [
      appInfo("example.notes", "Notes", "ui"),
      appInfo("example.indexer", "Indexer", "logic"),
      appInfo("example.git", "Git tools", "tool"),
    ];
    expect(describeCaller("example.notes", apps, say)).toMatchObject({
      id: "example.notes",
      name: "Notes",
      kind: "UI app",
    });
    expect(describeCaller("example.indexer", apps, say).kind).toBe("Logic app");
    expect(describeCaller("example.git", apps, say).kind).toBe("Tool app");
    expect(describeCaller("desk", apps, say)).toMatchObject({
      id: "desk",
      name: "endue",
      kind: "The desk itself",
    });
    expect(describeCaller("core", apps, say)).toMatchObject({ name: "endue", kind: "Core" });
    expect(describeCaller("example.gone", apps, say)).toMatchObject({
      id: "example.gone",
      name: "example.gone",
      kind: "App",
    });
    expect(describeCaller("cli", [], say)).toMatchObject({ name: "cli", kind: "endue" });
  });

  it("gives each caller a face: an app's own, Eris's, an icon for the kind, or letters", () => {
    const notes = appInfo("example.notes", "Notes", "ui");
    const apps = [
      { ...notes, manifest: { ...notes.manifest, icon: "note" } },
      appInfo("example.git", "Git tools", "tool"),
    ] as AppInfo[];
    const face = (id: string) => describeCaller(id, apps, say).face;
    expect(face("example.notes")).toEqual({ icon: "note", hue: "amber", letters: "N" });
    expect(face("example.git")).toEqual({ letters: "GT" });
    expect(face("example.gone")).toEqual({ letters: "G" });
    expect(face("agent:eris")).toMatchObject({ icon: "sparkle", hue: "eris" });
    expect(face("agent:mira")).toMatchObject({ icon: "user" });
    expect(face("mcp:github")).toMatchObject({ icon: "plug" });
    for (const own of ["desk", "core", "cli"]) expect(face(own)).toMatchObject({ icon: "shield" });
    // A colour is an app's: what is no app stands on the plain tile, and passes for none.
    for (const id of ["agent:mira", "mcp:github", "desk"]) expect(face(id).hue).toBeUndefined();
  });

  it("names an MCP server caller", () => {
    expect(describeCaller("mcp:github", [], say)).toMatchObject({
      id: "mcp:github",
      name: "MCP server github",
      kind: "MCP server",
    });
  });
});
