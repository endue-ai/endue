// The endue account's chat is changed only once the desk's key may (ADR 0820): publish for
// sending, reacting, editing and marking read, delete for deleting, widened on the person's own
// press and never on a conversation merely opened; any other connector's actions go as before.
import { describe, expect, it } from "vitest";
import { createActions } from "../ui/actions.js";
import { createKey, ENDUE_CHAT } from "../ui/key.js";

const ACCOUNT = { permission: "account:manage" };

function bridge(may: string[], after: { may: string[]; problem?: string }) {
  const calls: Array<[string, unknown]> = [];
  return {
    calls,
    call: async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === "account.connectors.status") return { enabled: true, may, connectors: [] };
      if (method === "account.connectors.enable")
        return { enabled: true, connectors: [], ...after };
      throw new Error(`unexpected ${method}`);
    },
  };
}

describe("the desk's key for the endue account's chat", () => {
  it("lets any other connector's action go without asking", async () => {
    const b = bridge([], { may: [] });
    expect(await createKey(b).ready("acme.slack", "send", true)).toBe(true);
    expect(b.calls).toEqual([]);
  });

  it("asks for publish to send and for delete to delete", async () => {
    const b = bridge(["read"], { may: ["read", "publish", "delete"] });
    const key = createKey(b);
    expect(await key.ready(ENDUE_CHAT, "send", true)).toBe(true);
    expect(await key.ready(ENDUE_CHAT, "delete", true)).toBe(true);
    const asked = b.calls.filter(([m]) => m === "account.connectors.enable").map(([, p]) => p);
    expect(asked).toEqual([
      { scope: ACCOUNT, allow: ["publish"] },
      { scope: ACCOUNT, allow: ["delete"] },
    ]);
  });

  it("marks nothing read on a conversation merely opened, and does on the person's press", async () => {
    const b = bridge(["read"], { may: ["read", "publish"] });
    const ran: Array<[string, unknown]> = [];
    const commands = { run: async (id: string, args?: unknown) => ran.push([id, args]) };
    const actions = createActions({
      bridge: b as never,
      commands: commands as never,
      data: {} as never,
    });
    const args = { instance: "conn_1", channel: "C1", id: "C1:1.0" };
    await expect(actions.run(ENDUE_CHAT, "read", args, true)).rejects.toMatchObject({
      code: "keyNotYet",
    });
    expect(ran).toEqual([]);
    await actions.run(ENDUE_CHAT, "read", args);
    expect(ran).toEqual([[`${ENDUE_CHAT}.chat.read`, args]]);
  });

  it("says why when the account will not widen the key", async () => {
    const b = bridge(["read"], { may: ["read"], problem: "endue.ai refused a new key." });
    await expect(createKey(b).ready(ENDUE_CHAT, "send", true)).rejects.toMatchObject({
      code: "keyRefused",
      message:
        "The endue account's chat cannot be changed from this desk. endue.ai refused a new key.",
      cause: "endue.ai refused a new key.",
    });
  });
});
