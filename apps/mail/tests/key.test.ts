// The endue account's mail is changed only once the desk's key may publish (ADR 0819): widened on
// the person's own send, move or mark, never on a message merely opened; any other connector's
// actions go as before.
import { describe, expect, it } from "vitest";
import { createActions } from "../ui/actions.js";
import { createKey, ENDUE_MAIL } from "../ui/key.js";
import { say } from "./say";

/** A bridge whose key may `may`, and that widens it to `after` (or refuses with `problem`). */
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

const ACCOUNT = { permission: "account:manage" };

describe("the desk's key for the endue account's mail", () => {
  it("lets any other connector's action go without asking", async () => {
    const b = bridge([], { may: [] });
    expect(await createKey(b).ready("acme.imap", true)).toBe(true);
    expect(b.calls).toEqual([]);
  });

  it("goes when the key may publish, and is widened once on the person's own press", async () => {
    const ready = bridge(["read", "publish"], { may: [] });
    expect(await createKey(ready).ready(ENDUE_MAIL, false)).toBe(true);
    const b = bridge(["read"], { may: ["read", "publish"] });
    const key = createKey(b);
    expect(await key.ready(ENDUE_MAIL, false)).toBe(false);
    expect(b.calls.map(([m]) => m)).toEqual(["account.connectors.status"]);
    expect(await key.ready(ENDUE_MAIL, true)).toBe(true);
    expect(b.calls.at(-1)).toEqual([
      "account.connectors.enable",
      { scope: ACCOUNT, allow: ["publish"] },
    ]);
  });

  it("says why when the account will not widen the key", async () => {
    const b = bridge(["read"], { may: ["read"], problem: "endue.ai refused a new key." });
    await expect(createKey(b).ready(ENDUE_MAIL, true)).rejects.toMatchObject({
      id: "keyRefused",
      message:
        "The endue account's mail cannot be changed from this desk. endue.ai refused a new key.",
      cause: "endue.ai refused a new key.",
    });
  });

  it("marks nothing on a message merely opened, and marks on the person's press", async () => {
    const b = bridge(["read"], { may: ["read", "publish"] });
    const ran: Array<[string, unknown]> = [];
    const commands = { run: async (id: string, args?: unknown) => ran.push([id, args]) };
    const actions = createActions({ bridge: b as never, commands: commands as never }, say);
    const args = { instance: "conn_1", id: "g1", unread: false };
    await expect(actions.run(ENDUE_MAIL, "flag", args, true)).rejects.toMatchObject({
      id: "keyNotYet",
    });
    expect(ran).toEqual([]);
    await actions.run(ENDUE_MAIL, "flag", args);
    expect(ran).toEqual([[`${ENDUE_MAIL}.mail.flag`, args]]);
  });
});
