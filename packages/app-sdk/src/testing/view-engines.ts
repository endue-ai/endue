// The test host's copy of the core's rule for view engines (ADR 0948): `desk.views` and
// `desk.universal` name the view on every call they make for one, and a call that leaves it out is
// invalid_params, so an engine's test fails on the first call without it. The lists here are the
// ones scripts/view-engines.test.mjs and crates/desk-core/tests/view_for.rs check against.
import type { BridgeRequest, BridgeResponse } from "@endue-ai/bridge";

/** The apps that draw views for others, and the calls they make for a view (ADR 0948). */
export const VIEW_ENGINES = new Set(["desk.views", "desk.universal"]);
export const VIEW_METHODS = new Set([
  "data.query",
  "data.get",
  "data.subscribe",
  "cmd.invoke",
  "fs.read",
  "fs.list",
  "net.fetch",
  "shell.open",
]);

/**
 * As the core does: a view engine's call of a view method that names no view is invalid_params, so
 * an engine's test fails on the first call that leaves it out.
 */
export function unnamedView(caller: string, request: BridgeRequest): BridgeResponse | undefined {
  if (!VIEW_ENGINES.has(caller) || !VIEW_METHODS.has(request.method)) return undefined;
  if ((request.params as { view?: unknown } | undefined)?.view !== undefined) return undefined;
  const message = `${caller} draws views for others: name the view this call is made for (view)`;
  return { id: request.id, ok: false, error: { code: "invalid_params", message } };
}
