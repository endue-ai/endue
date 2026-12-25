// The manifest of the dock (ADR 0531): no surface of its own, a palette command that toggles it, a
// setting that opens it on a load, and the desk commands the app runs to float, place and size it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { wireDock } from "../ui/dock/wire.js";
import { manifest } from "./live-harness.js";

const repo = join(import.meta.dirname, "../../..");
const RUNS = [
  "desk.apps.open",
  "desk.windows.list",
  "desk.windows.float",
  "desk.windows.pin",
  "desk.windows.move",
  "desk.windows.resize",
  "desk.windows.close",
  "endue.local-models.open",
  "endue.local-models.eject",
];

describe("the dock in the manifest", () => {
  it("the manifest declares the dock's command, its setting and the desk commands it uses", async () => {
    const m = manifest();
    expect(m.surfaces.map((s: { id: string }) => s.id)).toEqual(["main"]);
    const command = m.contributes.commands.find(
      (c: { id: string }) => c.id === "endue.local-models.dock",
    );
    expect(command).toMatchObject({ titleMessage: "command.dock" });
    expect(command.agent).toBeUndefined();
    expect(m.contributes.settings["endue.local-models.dock-auto"]).toMatchObject({
      kind: "boolean",
      default: false,
    });
    const invokes = m.permissions.filter(
      (p: { permission: string }) => p.permission === "cmd:invoke",
    );
    expect(invokes.flatMap((p: { ids: string[] }) => p.ids)).toEqual(expect.arrayContaining(RUNS));

    // Answered: the main page wires it, and it toggles the dock.
    const handlers = new Map<string, () => unknown>();
    const ran: string[] = [];
    const S = {
      get: () => ({ servers: [], models: [], engines: [] }),
      on: () => () => {},
    };
    const store = { readJson: async () => undefined, writeJson: async () => undefined };
    const ctx = {
      appId: "endue.local-models",
      commands: {
        on: (id: string, fn: () => unknown) => handlers.set(id, fn),
        run: async (name: string) => {
          ran.push(name);
          return name === "desk.apps.open" ? { window: "endue.local-models@2" } : undefined;
        },
      },
      settings: { get: async () => undefined, onChange: () => () => {} },
    };
    const channel = { post() {}, close() {}, onmessage: null };
    wireDock(ctx, { S, store } as never, { channel });
    expect(await handlers.get("endue.local-models.dock")?.()).toEqual({ open: true });
    expect(ran).toContain("desk.apps.open");

    // Valid against the app spec: its permission schema has the kind the dock's runs use.
    const schema = readFileSync(join(repo, "specs/app/v0/permission.schema.json"), "utf8");
    expect(schema).toContain('"const": "cmd:invoke"');
  });
});
