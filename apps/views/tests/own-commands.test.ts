// desk.views' commands that act for the person (ADR 0432): opening an item's original link and
// asking for a view's access take the desk's call and the app's own, never another caller's.
import { describe, expect, it } from "vitest";
import { madeFor, wireOwnCommands } from "../ui/own-commands.js";
import { say } from "./say";

type Handler = (args: unknown, from: { caller: string; onBehalfOf?: string }) => unknown;

function wired() {
  const on = new Map<string, Handler>();
  const calls: string[] = [];
  const ctx = {
    appId: "desk.views",
    messages: { t: say },
    commands: {
      on: (name: string, handler: Handler) => {
        on.set(name, handler);
        return () => {};
      },
    },
    bridge: {
      call: async (method: string) => {
        calls.push(method);
        return { opened: true };
      },
    },
    perm: {
      request: async () => {
        calls.push("perm.request");
        return { granted: false };
      },
    },
  };
  wireOwnCommands(ctx as unknown as Parameters<typeof wireOwnCommands>[0], {
    title: () => "Today",
    refreshRefused: async () => {},
  });
  return { on, calls };
}

describe("desk.views' own commands", () => {
  it("open a link and ask for access for the desk and the app, never for an agent", async () => {
    const { on, calls } = wired();
    const url = { url: "https://endue.ai" };
    for (const from of [
      { caller: "agent:mira" },
      { caller: "example.other" },
      { caller: "desk.universal", onBehalfOf: "agent:mira" },
    ]) {
      await expect(async () => on.get("desk.views.open-original")?.(url, from)).rejects.toThrow(
        /may not run this/,
      );
      await expect(async () => on.get("desk.views.request-access")?.({}, from)).rejects.toThrow(
        /may not run this/,
      );
    }
    expect(calls).toEqual([]);
    await on.get("desk.views.open-original")?.(url, { caller: "desk" });
    await on.get("desk.views.open-original")?.(url, { caller: "desk.views" });
    await on.get("desk.views.request-access")?.({}, { caller: "desk" });
    expect(calls).toEqual(["shell.open", "shell.open", "perm.request"]);
  });

  it("names who a run is made for: the asker behind the caller, never the desk or itself", () => {
    expect(madeFor({ caller: "agent:mira" }, "desk.views")).toBe("agent:mira");
    expect(madeFor({ caller: "desk.universal", onBehalfOf: "agent:mira" }, "desk.views")).toBe(
      "agent:mira",
    );
    expect(madeFor({ caller: "desk" }, "desk.views")).toBeUndefined();
    expect(madeFor({ caller: "desk.views" }, "desk.views")).toBeUndefined();
    expect(madeFor(undefined, "desk.views")).toBeUndefined();
  });
});
