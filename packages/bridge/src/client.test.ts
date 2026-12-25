import { describe, expect, it } from "vitest";
import type { BridgeRequest, BridgeResponse, FsReadPermission } from "./index";
import { BridgeCallError, BridgeClient, browserStub, StubError } from "./index";

const scope: FsReadPermission = { permission: "fs:read", paths: ["~/**"] };

describe("BridgeClient", () => {
  it("resolves the result of a successful call", async () => {
    const client = new BridgeClient(
      browserStub({ "fs.read": () => ({ content: "# Notes", encoding: "utf8" }) }),
    );
    await expect(client.call("fs.read", { path: "~/notes.md", scope })).resolves.toEqual({
      content: "# Notes",
      encoding: "utf8",
    });
  });

  it("rejects with unsupported when no handler serves the method", async () => {
    const client = new BridgeClient(browserStub({}));
    const failure = await client.call("fs.read", { path: "~/notes.md", scope }).catch((e) => e);
    expect(failure).toBeInstanceOf(BridgeCallError);
    expect(failure).toMatchObject({ code: "unsupported", permission: undefined });
    expect(failure.message).toMatch(/fs\.read is not served by the browser stub/);
  });

  it("gives every request a new id", async () => {
    const seen: number[] = [];
    const client = new BridgeClient({
      name: "spy",
      call: async (request: BridgeRequest): Promise<BridgeResponse> => {
        seen.push(request.id);
        return { id: request.id, ok: true, result: { grants: [] } };
      },
      onEvent: () => () => {},
    });
    await client.call("perm.query", {});
    await client.call("perm.query", {});
    expect(seen).toEqual([1, 2]);
  });

  it("exposes the adapter name", () => {
    expect(new BridgeClient(browserStub({})).adapterName).toBe("browser");
  });
});

describe("browserStub", () => {
  it("delivers emitted events to listeners until they unsubscribe", () => {
    const stub = browserStub({});
    const seen: string[] = [];
    const off = stub.onEvent((event) => seen.push(event.event));
    stub.emit({ event: "perm.changed", data: { grantId: "g1", change: "revoked" } });
    off();
    stub.emit({ event: "perm.changed", data: { grantId: "g2", change: "revoked" } });
    expect(seen).toEqual(["perm.changed"]);
  });
});

describe("callers", () => {
  it("reach the adapter, and forward() keeps the app's own request", async () => {
    const stub = browserStub({ "perm.query": () => ({ grants: [] }) });
    const client = new BridgeClient(stub);
    await client.call("perm.query", {}, { caller: "example.a" });
    const response = await client.forward(
      { id: 41, method: "perm.query", params: {} },
      "example.b",
    );
    expect(response).toEqual({ id: 41, ok: true, result: { grants: [] } });
    expect(stub.log.map((entry) => [entry.caller, entry.request.id])).toEqual([
      ["example.a", 1],
      ["example.b", 41],
    ]);
  });
});

describe("onRefused", () => {
  /** A core whose store takes nothing: its disk is full. */
  const full = () =>
    new BridgeClient(
      browserStub({
        "store.get": () => ({}),
        "store.set": () => {
          throw new StubError("io_error", "could not save store.json: No space left on device");
        },
      }),
    );

  it("hears a call of the runtime's own that the core refused, beside the caller", async () => {
    const client = full();
    const heard: unknown[] = [];
    client.onRefused((error, request) => heard.push([error, request.method, request.params]));
    const params = { key: "promises", value: ["약속 하나"] };
    const failure = await client.call("store.set", params).catch((error) => error);
    expect(failure).toBeInstanceOf(BridgeCallError);
    expect(failure).toMatchObject({ method: "store.set", code: "io_error" });
    // The very error the caller got, so both read the same code and words.
    expect(heard).toEqual([[failure, "store.set", params]]);
  });

  it("hears nothing of a call that passed, of one made for an app or of an app's own", async () => {
    const client = full();
    const heard: string[] = [];
    client.onRefused((error) => heard.push(error.method));
    await client.call("store.get", { key: "promises" });
    const params = { key: "list", value: [1] };
    await expect(client.call("store.set", params, { caller: "example.a" })).rejects.toThrow();
    const answer = await client.forward({ id: 9, method: "store.set", params }, "example.b");
    expect(answer.ok).toBe(false);
    expect(heard).toEqual([]);
  });

  it("hears nothing of a call that was never answered", async () => {
    const client = new BridgeClient({
      name: "closing",
      call: async () => {
        throw new Error("the page is closing");
      },
      onEvent: () => () => {},
    });
    const heard: string[] = [];
    client.onRefused((error) => heard.push(error.method));
    await expect(client.call("store.set", { key: "a", value: 1 })).rejects.toThrow("is closing");
    expect(heard).toEqual([]);
  });

  it("a listener that throws changes nothing for the caller or for the next one", async () => {
    const client = full();
    const heard: string[] = [];
    client.onRefused(() => {
      throw new Error("the listener's own fault");
    });
    const off = client.onRefused((error) => heard.push(error.code));
    const set = () => client.call("store.set", { key: "a", value: 1 }).catch((error) => error);
    expect(await set()).toBeInstanceOf(BridgeCallError);
    // Taken off, it hears no more; taken off again, nothing happens.
    off();
    off();
    expect(await set()).toBeInstanceOf(BridgeCallError);
    expect(heard).toEqual(["io_error"]);
  });
});
