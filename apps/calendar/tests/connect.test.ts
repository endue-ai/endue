import { describe, expect, it, vi } from "vitest";
import {
  CONNECTORS,
  type ConnectModel,
  createConnect,
  MAC_CALENDAR,
  macOf,
  refusalOf,
} from "../ui/connect.js";

// The ways in to the Calendar while nothing is open (ADR 1009): how the Mac's Calendar stands
// among the desk's connectors, connecting it with one press, and saying why that failed. The page
// used to say "run Open my calendar" and had nothing to press.

const t = (key: string) => key;
const mac = (instances?: unknown) => ({ id: MAC_CALENDAR, ...(instances ? { instances } : {}) });

/** The flow on a bridge that lists `listed` and connects as `connecting` says. */
function flow(listed: unknown = [mac()], connecting: () => Promise<unknown> = async () => ({})) {
  const calls: Array<{ method: string; params: unknown }> = [];
  const ran: Array<{ id: string; args: unknown }> = [];
  const drawn: ConnectModel[] = [];
  const state = { listed, connecting, connected: 0, made: 0, open: async () => null as unknown };
  const connect = createConnect({
    bridge: {
      call: async (method, params) => {
        calls.push({ method, params });
        if (method === "connector.list") {
          if (state.listed instanceof Error) throw state.listed;
          return { connectors: state.listed };
        }
        return state.connecting();
      },
    },
    commands: {
      run: async (id, args) => {
        ran.push({ id, args });
        return state.open();
      },
    },
    t,
    draw: (model) => drawn.push(model),
    connected: () => {
      state.connected += 1;
    },
    make: () => {
      state.made += 1;
    },
  });
  const lists = () => calls.filter((c) => c.method === "connector.list").length;
  const connects = () => calls.filter((c) => c.method === "connector.connect");
  return { connect, calls, ran, drawn, state, lists, connects };
}

describe("how the Mac's Calendar stands", () => {
  it("can be connected, is connected, or is not on this computer", () => {
    expect(macOf([mac()])).toBe("connect");
    expect(macOf([mac([])])).toBe("connect");
    expect(macOf([mac([{ id: "default" }])])).toBe("connected");
    expect(macOf([{ id: "desk.apple-mail" }, { id: "example.caldav" }])).toBe("absent");
    expect(macOf([])).toBe("absent");
  });

  it("is not there in a list that is none, or holds what is no connector", () => {
    for (const odd of [undefined, null, "desk.calendar", 7, {}, { connectors: [mac()] }])
      expect(macOf(odd), JSON.stringify(odd)).toBe("absent");
    expect(macOf([null, undefined, "x", 3, mac()])).toBe("connect");
    // Instances that are no list are none.
    expect(macOf([{ id: MAC_CALENDAR, instances: "many" }])).toBe("connect");
    // Listed twice: the first stands.
    expect(macOf([mac([{}]), mac()])).toBe("connected");
  });
});

describe("why a connect failed, in the person's words", () => {
  it("macOS waits on the person: where to allow it, with a lock, not as a failure", () => {
    const error = { code: "permission_denied", message: "tcc" };
    expect(refusalOf(error, t)).toEqual({
      text: "connect.denied",
      error,
      tone: "attention",
      icon: "lock",
    });
  });

  it("anything else could not connect, and keeps its error for Details", () => {
    for (const error of [new Error("boom"), { code: "timeout" }, "text", null, undefined]) {
      const panel = refusalOf(error, t);
      expect(panel.title, String(error)).toBe("connect.failed");
      expect(panel.error).toBe(error);
      expect(panel.tone).not.toBe("attention");
    }
  });
});

describe("the ways in, as the page comes to show nothing", () => {
  it("reads the connectors when the empty page shows, once for each time it comes to", async () => {
    const f = flow();
    expect(f.connect.model()).toEqual({ mac: "absent", busy: false, failure: null });
    await f.connect.shown(true);
    expect(f.calls).toEqual([{ method: "connector.list", params: { scope: CONNECTORS } }]);
    expect(f.drawn).toEqual([{ mac: "connect", busy: false, failure: null }]);
    // Each draw of the page says it again: nothing is read again.
    for (let i = 0; i < 5; i++) await f.connect.shown(true);
    expect(f.lists()).toBe(1);
    // Something opened, then closed again: the ways are read anew.
    await f.connect.shown(false);
    f.state.listed = [mac([{ id: "default" }])];
    await f.connect.shown(true);
    expect(f.lists()).toBe(2);
    expect(f.drawn.at(-1)?.mac).toBe("connected");
  });

  it("a desk that cannot list them shows the ways that need none", async () => {
    const f = flow(new Error("no bridge"));
    await f.connect.shown(true);
    expect(f.drawn).toEqual([{ mac: "absent", busy: false, failure: null }]);
  });

  it("a list answered after something opened draws nothing", async () => {
    let answer: ((value: unknown) => void) | undefined;
    const drawn: ConnectModel[] = [];
    const connect = createConnect({
      bridge: {
        call: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
      commands: { run: async () => null },
      t,
      draw: (model) => drawn.push(model),
      make: () => {},
    });
    const showing = connect.shown(true);
    await connect.shown(false);
    answer?.({ connectors: [mac()] });
    await showing;
    expect(drawn).toEqual([]);
  });

  it("says itself again in another language only while it shows", async () => {
    const f = flow();
    f.connect.speak();
    expect(f.drawn).toEqual([]);
    await f.connect.shown(true);
    f.connect.speak();
    expect(f.drawn).toHaveLength(2);
    await f.connect.shown(false);
    f.connect.speak();
    expect(f.drawn).toHaveLength(2);
  });
});

describe("connecting the Mac's Calendar", () => {
  it("is one press: busy while it connects, then connected, and the layer hears", async () => {
    let done: ((value: unknown) => void) | undefined;
    const f = flow([mac()], () => new Promise((resolve) => (done = resolve)));
    await f.connect.shown(true);
    const pressed = f.connect.connect();
    expect(f.drawn.at(-1)).toEqual({ mac: "connect", busy: true, failure: null });
    // Pressed again while it connects: the same connect.
    void f.connect.connect();
    void f.connect.connect();
    done?.({});
    await pressed;
    expect(f.connects()).toEqual([
      { method: "connector.connect", params: { connector: MAC_CALENDAR, scope: CONNECTORS } },
    ]);
    expect(f.state.connected).toBe(1);
    expect(f.drawn.at(-1)).toEqual({ mac: "connected", busy: false, failure: null });
    // Connected: there is nothing left to connect.
    await f.connect.connect();
    expect(f.connects()).toHaveLength(1);
  });

  it("refused by macOS says where to allow it, and a later press that works takes that away", async () => {
    const refused = Object.assign(new Error("tcc"), { code: "permission_denied" });
    const f = flow([mac()], async () => {
      throw refused;
    });
    await f.connect.shown(true);
    await f.connect.connect();
    expect(f.drawn.at(-1)).toMatchObject({
      mac: "connect",
      busy: false,
      failure: { text: "connect.denied", tone: "attention", icon: "lock" },
    });
    expect(f.state.connected).toBe(0);
    f.state.connecting = async () => ({});
    await f.connect.connect();
    expect(f.drawn.at(-1)).toEqual({ mac: "connected", busy: false, failure: null });
    expect(f.state.connected).toBe(1);
  });

  it("a failure is forgotten once something opened", async () => {
    const f = flow([mac()], async () => {
      throw new Error("boom");
    });
    await f.connect.shown(true);
    await f.connect.connect();
    expect(f.connect.model().failure?.title).toBe("connect.failed");
    await f.connect.shown(false);
    expect(f.connect.model().failure).toBeNull();
  });

  it("does nothing where the Mac's Calendar is not on this computer", async () => {
    const f = flow([]);
    await f.connect.shown(true);
    await f.connect.connect();
    expect(f.connects()).toEqual([]);
  });
});

describe("the other two ways", () => {
  it("a file is picked in the desk's own picker, and a picker that fails says nothing", async () => {
    const f = flow();
    await f.connect.pick();
    expect(f.ran).toEqual([{ id: "desk.files.open", args: undefined }]);
    f.state.open = vi.fn(async () => {
      throw new Error("cancelled");
    });
    await expect(f.connect.pick()).resolves.toBeUndefined();
  });

  it("a new calendar is the app's own to make", () => {
    const f = flow();
    f.connect.make();
    f.connect.make();
    expect(f.state.made).toBe(2);
    expect(f.ran).toEqual([]);
  });
});
