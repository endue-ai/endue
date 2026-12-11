// What a confined process was refused (ADR 0505) reaches the person: the core puts it on the perm
// log with its path or host, this app hears the entry and lists it with Allow, which grants that
// path or host to the caller for always. An unconfined spawn says what it means.
import { describe, expect, it } from "vitest";
import type { CallerGrant, LogEntry, PermGrantParams } from "../../../packages/bridge/src/index";
import { describePermission } from "../ui/describe.js";
import { grant, type Handlers, MANAGE, mount } from "./harness";
import { say } from "./say";

function core(): Handlers & { granted: PermGrantParams[]; subscribed: string[][] } {
  const granted: PermGrantParams[] = [];
  const subscribed: string[][] = [];
  let held: CallerGrant[] = [];
  return {
    granted,
    subscribed,
    "app.list": () => ({ apps: [] }),
    "events.subscribe": (params: { names: string[] }) => {
      subscribed.push(params.names);
      return { subscriptionId: "sub-1" };
    },
    "perm.list": () => ({ grants: held }),
    "perm.grant": (params: PermGrantParams) => {
      granted.push(params);
      const made = grant(params.caller, `g${granted.length}`, params.permission, params.duration);
      held = [...held, made];
      return { grant: made.grant };
    },
  } as Handlers & { granted: PermGrantParams[]; subscribed: string[][] };
}

const entry = (fields: Record<string, unknown>, channel = "perm"): LogEntry => ({
  at: "2026-12-11T10:00:00Z",
  channel,
  level: "warn",
  message: "mcp:files denied net:fetch registry.npmjs.org (confined)",
  fields,
});

const NPM = { permission: "net:fetch", hosts: ["registry.npmjs.org"] };

describe("confined refusals", () => {
  it("are heard on the perm log and listed with Allow, for always", async () => {
    const handlers = core();
    const { app, host, view, settle } = await mount(handlers);
    expect(handlers.subscribed.flat()).toContain("log.entry");
    const fields = {
      caller: "mcp:files",
      permission: "net:fetch",
      scope: NPM,
      decision: "denied",
      target: "registry.npmjs.org",
      confined: true,
    };
    host.emit({ event: "log.entry", data: entry(fields) });
    // Not confined, another channel or another decision: not a confined refusal.
    host.emit({ event: "log.entry", data: entry({ ...fields, confined: undefined }) });
    host.emit({ event: "log.entry", data: entry(fields, "mcp:files") });
    host.emit({ event: "log.entry", data: entry({ ...fields, decision: "allowed" }) });
    await settle();
    const items = view.refused.at(-1) ?? [];
    expect(items).toHaveLength(1);
    expect(items[0]?.scope).toBe("registry.npmjs.org");
    expect(items[0]?.duration).toBe("Always");

    await app.allow(items[0]?.key ?? "");
    await settle();
    expect(handlers.granted).toEqual([
      expect.objectContaining({
        caller: "mcp:files",
        permission: NPM,
        duration: "always",
        scope: MANAGE,
      }),
    ]);
    expect(view.refused.at(-1)).toEqual([]);
  });

  it("an unconfined spawn says it runs with the person's full rights", () => {
    const { scope } = describePermission(
      { permission: "proc:spawn", commands: ["npx"], unconfined: true },
      say,
    );
    expect(scope).toBe("npx, unconfined, with your full rights");
  });
});
