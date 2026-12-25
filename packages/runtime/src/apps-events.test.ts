import {
  type AppInfo,
  BridgeClient,
  type BridgeEvent,
  type BridgeRequest,
  browserStub,
} from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { type EventRoutes, forwardCalls, routeEvent } from "./apps-events";
import { WindowSearch } from "./apps-search";
import { AppInstances } from "./instances";
import { Owners } from "./owners";

const TERMINAL = "endue.terminal";
const spawn: BridgeRequest = {
  id: 1,
  method: "proc.spawn",
  params: {
    command: "zsh",
    pty: { cols: 80, rows: 24 },
    scope: { permission: "proc:spawn", commands: ["zsh"], pty: true },
  },
};
const read: BridgeRequest = { id: 2, method: "init.get", params: {} };
const output = (data: string): BridgeEvent => ({
  event: "proc.output",
  data: { procId: "p1", stream: "pty", data, encoding: "utf8" },
});

/** One Terminal window whose `init.get` answers when `finish` says. */
function desk() {
  let finish = () => {};
  const instances = new AppInstances();
  instances.add(TERMINAL);
  const mounted = new Map([[TERMINAL, { id: TERMINAL, builtIn: true } as AppInfo]]);
  const posted: unknown[] = [];
  const routes: EventRoutes = {
    stores: { before: (_, request) => request, after: (_, __, response) => response },
    bridge: new BridgeClient(
      browserStub({
        "proc.spawn": () => ({ procId: "p1", pid: 4 }),
        "init.get": () =>
          new Promise((resolve) => {
            finish = () => resolve({ profile: "desk", settings: {} });
          }),
      }),
    ),
    owners: new Owners(),
    instances,
    commands: { observe() {} } as unknown as EventRoutes["commands"],
    mounted,
    post: (_key, message) => void posted.push(message),
  };
  const call = (...calls: BridgeRequest[]) =>
    forwardCalls(TERMINAL, calls, routes, new WindowSearch(instances, mounted));
  return { routes, posted, call, finish: () => finish() };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("answers each call of a batch as it settles, its early events after its answer", async () => {
  const { routes, posted, call, finish } = desk();
  const all = call(spawn, read);
  routeEvent(output("a"), routes);
  await settle();
  // The slow init.get is still out: the spawn is answered and its output flows.
  const answered = { type: "desk:results", results: [{ id: 1, response: expect.anything() }] };
  expect(posted).toEqual([answered, { type: "desk:event", event: output("a") }]);
  routeEvent(output("b"), routes);
  expect(posted.at(-1)).toEqual({ type: "desk:event", event: output("b") });
  finish();
  await all;
  expect(posted.at(-1)).toEqual({
    type: "desk:results",
    results: [{ id: 2, response: expect.anything() }],
  });
});

it("keeps no event for later once the calls are answered", async () => {
  const { routes, posted, call } = desk();
  await call(spawn);
  routes.owners.drop(TERMINAL);
  for (let i = 0; i < 100; i++) routeEvent(output(`${i}`), routes);
  posted.length = 0;
  await call(spawn);
  expect(posted).toHaveLength(1);
});
