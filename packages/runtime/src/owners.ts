/**
 * Routes owned events (brain turns, fs watches, data subscriptions, processes, sockets, database sessions, web views) to the app whose
 * call started them: an app hears about its own work and nothing of other apps'. Events that arrive before the
 * call's answer names their key wait for the claim, in order, so a process that writes at once is
 * not missed. They wait only while such a call is out: most events nobody owns are another caller's
 * or a closed window's, which nobody will claim.
 */
import type {
  BrainAskResult,
  BrainSayResult,
  BridgeEvent,
  BridgeRequest,
  BridgeResponse,
  DataSubscribeResult,
  DbOpenResult,
  FsWatchResult,
  NetConnectResult,
  ProcSpawnResult,
  WebOpenResult,
} from "@endue-ai/bridge";

/** How many unclaimed keys keep their early events. */
const EARLY_KEYS = 32;
/** How many each keeps: far more than a process writes before its call is answered. */
export const EARLY_EVENTS = 4096;

/** The key an owned event belongs to, or undefined for events that are not owned by one app. */
export function eventKey(event: BridgeEvent): string | undefined {
  switch (event.event) {
    case "brain.turn":
      return `turn:${event.data.turnId}`;
    case "fs.changed":
      return `watch:${event.data.watchId}`;
    case "data.changed":
      return `sub:${event.data.subscriptionId}`;
    case "proc.output":
    case "proc.exit":
      return `proc:${event.data.procId}`;
    case "net.data":
    case "net.closed":
      return `net:${event.data.socketId}`;
    case "db.notice":
    case "db.notification":
    case "db.parameter":
    case "db.closed":
      return `db:${event.data.sessionId}`;
    case "web.changed":
      return `web:${event.data.viewId}`;
    default:
      return undefined;
  }
}

/** The calls whose answer names a key, and that key. */
const CLAIMS: Partial<Record<BridgeRequest["method"], (result: never) => string | undefined>> = {
  "brain.say": (r: BrainSayResult) => `turn:${r.turnId}`,
  // An ask's turn is the asker's as a say's is (ADR 0059): it carries the answer.
  "brain.ask": (r: BrainAskResult) => `turn:${r.turnId}`,
  "fs.watch": (r: FsWatchResult) => `watch:${r.watchId}`,
  "data.subscribe": (r: DataSubscribeResult) => `sub:${r.subscriptionId}`,
  "proc.spawn": (r: ProcSpawnResult) => `proc:${r.procId}`,
  "net.connect": (r: NetConnectResult) => `net:${r.socketId}`,
  // A refused sign-in, or one that needs a password, opened no session.
  "db.open": (r: DbOpenResult) => (r.sessionId ? `db:${r.sessionId}` : undefined),
  "web.open": (r: WebOpenResult) => `web:${r.viewId}`,
};

/** The key a successful call starts: its events go to the app that made the call. */
export function claimKey(request: BridgeRequest, response: BridgeResponse): string | undefined {
  return response.ok ? CLAIMS[request.method]?.(response.result as never) : undefined;
}

/** Whether the event is the last one for its key. */
function ends(event: BridgeEvent): boolean {
  if (event.event === "brain.turn") {
    return event.data.kind === "completed" || event.data.kind === "error";
  }
  if (event.event === "web.changed") return event.data.closed === true;
  return event.event === "proc.exit" || event.event === "net.closed" || event.event === "db.closed";
}

export class Owners {
  readonly #owners = new Map<string, string>();
  readonly #early = new Map<string, BridgeEvent[]>();
  /** The calls out now whose answer may claim a key. */
  #claiming = 0;

  /** A call leaves: while one that may claim a key is out, the events nobody owns wait. */
  started(request: BridgeRequest): void {
    if (request.method in CLAIMS) this.#claiming++;
  }

  /** The call's answer is in, and claimed. After the last one nobody claims what still waits. */
  settled(request: BridgeRequest): void {
    if (request.method in CLAIMS && --this.#claiming === 0) this.#early.clear();
  }

  /**
   * The app an owned event goes to. Undefined when nobody owns the key: the event waits for a
   * claim, if a call is out that may make it, and the oldest goes once too many wait.
   */
  route(event: BridgeEvent, key: string): string | undefined {
    const owner = this.#owners.get(key);
    if (owner === undefined) {
      if (this.#claiming === 0) return undefined;
      const early = this.#early.get(key) ?? [];
      early.push(event);
      if (early.length > EARLY_EVENTS) early.shift();
      this.#early.set(key, early);
      const oldest = this.#early.keys().next().value;
      if (this.#early.size > EARLY_KEYS && oldest !== undefined) this.#early.delete(oldest);
      return undefined;
    }
    if (ends(event)) this.#owners.delete(key);
    return owner;
  }

  /** A call's answer names its key: hand back the events that came early, now owned, in order. */
  claim(request: BridgeRequest, response: BridgeResponse, owner: string): BridgeEvent[] {
    const key = claimKey(request, response);
    if (key === undefined) return [];
    this.#owners.set(key, owner);
    const early = this.#early.get(key) ?? [];
    this.#early.delete(key);
    return early.filter((event) => this.route(event, key) !== undefined);
  }

  /** A key ended on purpose (data.unsubscribe): nothing more is routed for it. */
  release(key: string): void {
    this.#owners.delete(key);
    this.#early.delete(key);
  }

  /** The keys `owner` holds that start with `prefix` (`db:` for its database sessions). */
  held(owner: string, prefix: string): string[] {
    return [...this.#owners]
      .filter(([k, o]) => o === owner && k.startsWith(prefix))
      .map(([k]) => k);
  }

  /** Forget everything `owner` held: its surface went away. */
  drop(owner: string): void {
    for (const [key, holder] of this.#owners) if (holder === owner) this.#owners.delete(key);
  }
}
