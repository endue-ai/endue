import type { BridgeEvent, BridgeRequest, BridgeResponse } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { claimKey, EARLY_EVENTS, eventKey, Owners } from "./owners";

const fsWatch: BridgeRequest = {
  id: 1,
  method: "fs.watch",
  params: { path: "~/Documents", scope: { permission: "fs:read", paths: ["~/Documents/**"] } },
};
const procSpawn: BridgeRequest = {
  id: 2,
  method: "proc.spawn",
  params: {
    command: "zsh",
    pty: { cols: 80, rows: 24 },
    scope: { permission: "proc:spawn", commands: ["zsh"], pty: true },
  },
};
const brainSay: BridgeRequest = {
  id: 3,
  method: "brain.say",
  params: { text: "hi", scope: { permission: "brain:converse" } },
};
const dataSubscribe: BridgeRequest = {
  id: 4,
  method: "data.subscribe",
  params: { query: { kinds: ["note"] }, scope: { permission: "data:read" } },
};
const ok = (id: number, result: unknown): BridgeResponse => ({ id, ok: true, result });

const changed = (watchId: string): BridgeEvent => ({
  event: "fs.changed",
  data: { watchId, path: "~/Documents/a.md", change: "modified" },
});
const output = (procId: string, data: string): BridgeEvent => ({
  event: "proc.output",
  data: { procId, stream: "pty", data, encoding: "utf8" },
});
const exit = (procId: string): BridgeEvent => ({ event: "proc.exit", data: { procId, code: 0 } });
const dataChanged = (subscriptionId: string): BridgeEvent => ({
  event: "data.changed",
  data: { subscriptionId, changes: [] },
});
const turn = (turnId: string, kind: "started" | "completed"): BridgeEvent => ({
  event: "brain.turn",
  data: { turnId, kind },
});

const route = (owners: Owners, event: BridgeEvent) => {
  const key = eventKey(event);
  return key === undefined ? "everyone" : owners.route(event, key);
};

describe("Owners", () => {
  it("names the key of every owned event and of the call that starts it", () => {
    expect(eventKey(changed("w1"))).toBe("watch:w1");
    expect(eventKey(output("p1", "a"))).toBe("proc:p1");
    expect(eventKey(exit("p1"))).toBe("proc:p1");
    expect(eventKey(turn("t1", "started"))).toBe("turn:t1");
    expect(eventKey({ event: "perm.changed", data: { grantId: "g1", change: "revoked" } })).toBe(
      undefined,
    );
    expect(claimKey(fsWatch, ok(1, { watchId: "w1" }))).toBe("watch:w1");
    expect(claimKey(procSpawn, ok(2, { procId: "p1", pid: 4 }))).toBe("proc:p1");
    expect(claimKey(brainSay, ok(3, { turnId: "t1" }))).toBe("turn:t1");
  });

  it("sends a brain.ask's turn to the app that asked, and to no other", () => {
    const brainAsk: BridgeRequest = {
      id: 5,
      method: "brain.ask",
      params: {
        prompt: "Explain this statement.",
        tool: { name: "explain_sql", description: "Explain.", schema: { type: "object" } },
        scope: { permission: "brain:ask" },
      },
    };
    expect(claimKey(brainAsk, ok(5, { turnId: "a1" }))).toBe("turn:a1");
    const owners = new Owners();
    owners.started(brainAsk);
    // The turn may end before the ask's answer names it: it waits for the claim.
    expect(route(owners, turn("a1", "completed"))).toBeUndefined();
    expect(owners.claim(brainAsk, ok(5, { turnId: "a1" }), "endue.database")).toEqual([
      turn("a1", "completed"),
    ]);
    owners.claim(brainAsk, ok(5, { turnId: "a2" }), "endue.network");
    expect(route(owners, turn("a2", "started"))).toBe("endue.network");
  });

  it("sends a data subscription's changes to its subscriber until it unsubscribes", () => {
    const owners = new Owners();
    expect(claimKey(dataSubscribe, ok(4, { subscriptionId: "s1" }))).toBe("sub:s1");
    owners.claim(dataSubscribe, ok(4, { subscriptionId: "s1" }), "endue.mail");
    expect(route(owners, dataChanged("s1"))).toBe("endue.mail");
    expect(route(owners, dataChanged("s2"))).toBeUndefined();
    owners.release("sub:s1");
    expect(route(owners, dataChanged("s1"))).toBeUndefined();
  });

  it("sends a watch's changes only to the app that started it", () => {
    const owners = new Owners();
    owners.claim(fsWatch, ok(1, { watchId: "w1" }), "endue.notes");
    expect(route(owners, changed("w1"))).toBe("endue.notes");
    expect(route(owners, changed("w2"))).toBeUndefined();
  });

  it("holds output that arrives before the spawn's answer, then hands it over in order", () => {
    const owners = new Owners();
    owners.started(procSpawn);
    expect(route(owners, output("p1", "a"))).toBeUndefined();
    expect(route(owners, output("p1", "b"))).toBeUndefined();
    const early = owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal");
    expect(early).toEqual([output("p1", "a"), output("p1", "b")]);
    expect(route(owners, output("p1", "c"))).toBe("endue.terminal");
  });

  it("forgets a process after its exit and a turn after its end", () => {
    const owners = new Owners();
    owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal");
    expect(route(owners, exit("p1"))).toBe("endue.terminal");
    expect(route(owners, output("p1", "late"))).toBeUndefined();

    owners.claim(brainSay, ok(3, { turnId: "t1" }), "endue.eris");
    expect(route(owners, turn("t1", "started"))).toBe("endue.eris");
    expect(route(owners, turn("t1", "completed"))).toBe("endue.eris");
    expect(route(owners, turn("t1", "started"))).toBeUndefined();
  });

  it("a process that exits before the spawn's answer is handed over whole, then forgotten", () => {
    const owners = new Owners();
    owners.started(procSpawn);
    route(owners, output("p1", "a"));
    route(owners, exit("p1"));
    expect(owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal")).toEqual([
      output("p1", "a"),
      exit("p1"),
    ]);
    expect(route(owners, output("p1", "late"))).toBeUndefined();
  });

  it("drops an owner's keys with it and ignores failed calls", () => {
    const owners = new Owners();
    owners.claim(fsWatch, ok(1, { watchId: "w1" }), "endue.notes");
    owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal");
    owners.drop("endue.notes");
    expect(route(owners, changed("w1"))).toBeUndefined();
    expect(route(owners, output("p1", "a"))).toBe("endue.terminal");

    const failed: BridgeResponse = {
      id: 2,
      ok: false,
      error: { code: "permission_denied", message: "no" },
    };
    expect(owners.claim(procSpawn, failed, "endue.terminal")).toEqual([]);
  });

  it("keeps the early events of at most 32 keys", () => {
    const owners = new Owners();
    owners.started(procSpawn);
    for (let i = 0; i < 33; i++) route(owners, output(`p${i}`, "x"));
    expect(owners.claim(procSpawn, ok(2, { procId: "p0" }), "endue.terminal")).toEqual([]);
    expect(owners.claim(procSpawn, ok(2, { procId: "p32" }), "endue.terminal")).toEqual([
      output("p32", "x"),
    ]);
  });

  it("keeps the early events of a key up to a cap, the oldest dropped first", () => {
    const owners = new Owners();
    owners.started(procSpawn);
    for (let i = 0; i < EARLY_EVENTS + 10; i++) route(owners, output("p1", `${i}`));
    const early = owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal");
    expect(early).toHaveLength(EARLY_EVENTS);
    expect(early[0]).toEqual(output("p1", "10"));
  });

  it("holds nothing while no call that may claim it is out", () => {
    const owners = new Owners();
    const claimed = () => owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal");
    route(owners, output("p1", "nobody's"));
    expect(claimed()).toEqual([]);

    // A closed window's program writes on.
    owners.drop("endue.terminal");
    route(owners, output("p1", "nobody's"));
    expect(claimed()).toEqual([]);

    // A call that claims nothing holds nothing.
    owners.drop("endue.terminal");
    owners.started({ id: 9, method: "init.get", params: {} });
    route(owners, output("p1", "nobody's"));
    expect(claimed()).toEqual([]);
  });

  it("drops what waited once the last call that could claim it has settled", () => {
    const owners = new Owners();
    owners.started(procSpawn);
    owners.started(brainSay);
    route(owners, output("p1", "a"));
    owners.settled(brainSay);
    route(owners, output("p1", "b"));
    owners.settled(procSpawn);
    expect(owners.claim(procSpawn, ok(2, { procId: "p1" }), "endue.terminal")).toEqual([]);
  });

  it("routes a socket's bytes to the app that connected it, and forgets it once it closes", () => {
    const connect: BridgeRequest = {
      id: 5,
      method: "net.connect",
      params: {
        host: "studio.local",
        port: 5900,
        scope: { permission: "net:connect", hosts: ["studio.local:5900"] },
      },
    };
    const bytes: BridgeEvent = { event: "net.data", data: { socketId: "s-1", data: "UkZC" } };
    const closed: BridgeEvent = { event: "net.closed", data: { socketId: "s-1" } };
    expect(eventKey(bytes)).toBe("net:s-1");
    expect(claimKey(connect, ok(5, { socketId: "s-1" }))).toBe("net:s-1");
    const owners = new Owners();
    owners.started(connect);
    // The server speaks first: its greeting can come before net.connect's answer.
    expect(route(owners, bytes)).toBeUndefined();
    expect(owners.claim(connect, ok(5, { socketId: "s-1" }), "endue.screens")).toEqual([bytes]);
    expect(route(owners, closed)).toBe("endue.screens");
    expect(route(owners, bytes)).toBeUndefined();
  });

  it("routes a database session's events to the app that opened it, until it closes (ADR 0281)", () => {
    const open: BridgeRequest = {
      id: 6,
      method: "db.open",
      params: {
        engine: "postgresql",
        host: "db.example.test",
        database: "shop",
        user: "reader",
        scope: { permission: "db:connect", hosts: ["db.example.test:5432"] },
      },
    };
    const notice: BridgeEvent = {
      event: "db.notice",
      data: {
        sessionId: "d-1",
        notice: { severity: "NOTICE", localSeverity: "NOTICE", code: "00000", message: "hi" },
      },
    };
    const notified: BridgeEvent = {
      event: "db.notification",
      data: { sessionId: "d-1", pid: 7, channel: "orders", payload: "7" },
    };
    const changed: BridgeEvent = {
      event: "db.parameter",
      data: { sessionId: "d-1", name: "TimeZone", value: "UTC" },
    };
    const closed: BridgeEvent = {
      event: "db.closed",
      data: { sessionId: "d-1", reason: "closed" },
    };
    for (const event of [notice, notified, changed, closed]) expect(eventKey(event)).toBe("db:d-1");
    expect(claimKey(open, ok(6, { sessionId: "d-1", pid: 7 }))).toBe("db:d-1");
    expect(claimKey(open, ok(6, { needsPassword: true }))).toBeUndefined();
    const owners = new Owners();
    owners.started(open);
    // A notice of the sign-in can come before db.open's answer.
    expect(route(owners, notice)).toBeUndefined();
    expect(owners.claim(open, ok(6, { sessionId: "d-1", pid: 7 }), "endue.database")).toEqual([
      notice,
    ]);
    expect(route(owners, notified)).toBe("endue.database");
    expect(route(owners, closed)).toBe("endue.database");
    expect(route(owners, changed)).toBeUndefined();
  });

  it("routes a web view's changes to the window that opened it, until it closes (ADR 0216)", () => {
    const webOpen: BridgeRequest = {
      id: 9,
      method: "web.open",
      params: { url: "https://example.com/", scope: { permission: "web:browse" } },
    };
    const shows = (viewId: string, closed?: true): BridgeEvent => ({
      event: "web.changed",
      data: {
        viewId,
        url: "https://example.com/",
        title: "Example",
        loading: false,
        canGoBack: false,
        canGoForward: false,
        ...(closed ? { closed } : {}),
      },
    });
    expect(eventKey(shows("w-1"))).toBe("web:w-1");
    expect(claimKey(webOpen, ok(9, { viewId: "w-1" }))).toBe("web:w-1");
    const owners = new Owners();
    owners.started(webOpen);
    // Its first change may come before the call's answer: it waits, then goes to the opener.
    expect(owners.route(shows("w-1"), "web:w-1")).toBeUndefined();
    expect(owners.claim(webOpen, ok(9, { viewId: "w-1" }), "endue.browser@2")).toEqual([
      shows("w-1"),
    ]);
    expect(owners.route(shows("w-1"), "web:w-1")).toBe("endue.browser@2");
    expect(owners.route(shows("w-1", true), "web:w-1")).toBe("endue.browser@2");
    expect(owners.route(shows("w-1"), "web:w-1")).toBeUndefined();
  });
});
