import type {
  BridgeError,
  BridgeEvent,
  BridgeMethod,
  BridgeMethodMap,
  BridgeRequest,
  BridgeResponse,
  ErrorCode,
  Permission,
} from "./generated";

/** How a client reaches the core: the CEF shell in the app, a stub in tests and the browser. */
export interface BridgeAdapter {
  readonly name: string;
  /**
   * Send one request. `caller` names an app when the runtime calls on its behalf; without it
   * the runtime itself is the caller. Only the runtime can set it: apps never reach an adapter.
   */
  call(request: BridgeRequest, caller?: string): Promise<BridgeResponse>;
  onEvent(listener: (event: BridgeEvent) => void): () => void;
}

export interface CallOptions {
  /** The app this call is made for. */
  caller?: string;
}

export type ParamsOf<M extends BridgeMethod> = BridgeMethodMap[M]["params"];
export type ResultOf<M extends BridgeMethod> = BridgeMethodMap[M]["result"];

/** A bridge call that came back with ok: false. */
export class BridgeCallError extends Error {
  readonly method: BridgeMethod;
  readonly code: ErrorCode;
  readonly permission: Permission | undefined;

  constructor(method: BridgeMethod, error: BridgeError) {
    super(`${method}: ${error.code}: ${error.message}`);
    this.name = "BridgeCallError";
    this.method = method;
    this.code = error.code;
    this.permission = error.permission;
  }
}

/** Hears of a call the core refused: the error its caller got, and the request that was made. */
export type RefusedListener = (error: BridgeCallError, request: BridgeRequest) => void;

/** Typed bridge calls: `client.call("fs.read", params)` resolves to an `FsReadResult`. */
export class BridgeClient {
  readonly #adapter: BridgeAdapter;
  readonly #refused = new Set<RefusedListener>();
  #nextId = 1;

  constructor(adapter: BridgeAdapter) {
    this.#adapter = adapter;
  }

  get adapterName(): string {
    return this.#adapter.name;
  }

  async call<M extends BridgeMethod>(
    method: M,
    params: ParamsOf<M>,
    options: CallOptions = {},
  ): Promise<ResultOf<M>> {
    const request = { id: this.#nextId++, method, params } as BridgeRequest;
    const response = await this.#adapter.call(request, options.caller);
    if (response.ok) return response.result as ResultOf<M>;
    const error = new BridgeCallError(method, response.error);
    if (options.caller === undefined) this.#tell(error, request);
    throw error;
  }

  /**
   * Hear of every call of the runtime's own that came back with ok: false, beside the caller, who
   * may let its rejection go. A call made for an app is that app's to hear of, and one that was
   * never answered (the page closing) is nobody's. Returns the function that stops it.
   */
  onRefused(listener: RefusedListener): () => void {
    this.#refused.add(listener);
    return () => void this.#refused.delete(listener);
  }

  #tell(error: BridgeCallError, request: BridgeRequest): void {
    for (const listener of [...this.#refused]) {
      try {
        listener(error, request);
      } catch {
        // A listener's own failure is not the call's: the caller gets the core's answer.
      }
    }
  }

  /** Relay a request an app made, unchanged, and hand back the raw response. */
  forward(request: BridgeRequest, caller: string): Promise<BridgeResponse> {
    return this.#adapter.call(request, caller);
  }

  onEvent(listener: (event: BridgeEvent) => void): () => void {
    return this.#adapter.onEvent(listener);
  }
}
