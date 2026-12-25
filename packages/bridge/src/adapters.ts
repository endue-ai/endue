import type { BridgeAdapter, ParamsOf, ResultOf } from "./client";
import type { BridgeEvent, BridgeMethod, BridgeRequest, ErrorCode, Permission } from "./generated";

/** Stub answers by method. `caller` is the app a call is made for (undefined: the runtime). */
export type StubHandlers = {
  [M in BridgeMethod]?: (
    params: ParamsOf<M>,
    caller: string | undefined,
  ) => ResultOf<M> | Promise<ResultOf<M>>;
};

/** Throw this from a stub handler to answer with a specific error code (and missing permission). */
export class StubError extends Error {
  readonly code: ErrorCode;
  readonly permission: Permission | undefined;

  constructor(code: ErrorCode, message: string, permission?: Permission) {
    super(message);
    this.name = "StubError";
    this.code = code;
    this.permission = permission;
  }
}

/** A stub adapter: configured methods answer; a method nobody serves is `unsupported`. */
export interface BrowserStub extends BridgeAdapter {
  /** Deliver an event to the listeners, as the core would. */
  emit(event: BridgeEvent): void;
  /** Every request received, in order. */
  readonly calls: readonly BridgeRequest[];
  /** Every request with the caller it was made for (undefined: the runtime itself). */
  readonly log: ReadonlyArray<{ caller: string | undefined; request: BridgeRequest }>;
}

/** `observe` hears each call answered, by caller and outcome (stubCommands' `observe` counts them). */
export function browserStub(
  handlers: StubHandlers,
  observe?: (caller: string | undefined, ok: boolean) => void,
): BrowserStub {
  const listeners = new Set<(event: BridgeEvent) => void>();
  const calls: BridgeRequest[] = [];
  const log: Array<{ caller: string | undefined; request: BridgeRequest }> = [];
  return {
    name: "browser",
    calls,
    log,
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    call: async (request, caller) => {
      calls.push(request);
      log.push({ caller, request });
      const handler = handlers[request.method] as
        | ((params: unknown, caller: string | undefined) => unknown | Promise<unknown>)
        | undefined;
      if (!handler) {
        observe?.(caller, false);
        const message = `${request.method} is not served by the browser stub`;
        return { id: request.id, ok: false, error: { code: "unsupported", message } };
      }
      try {
        const result = await handler(request.params, caller);
        observe?.(caller, true);
        return { id: request.id, ok: true, result };
      } catch (error) {
        observe?.(caller, false);
        const permission = error instanceof StubError ? error.permission : undefined;
        return {
          id: request.id,
          ok: false,
          error: {
            code: error instanceof StubError ? error.code : "internal",
            message: error instanceof Error ? error.message : String(error),
            ...(permission ? { permission } : {}),
          },
        };
      }
    },
  };
}
