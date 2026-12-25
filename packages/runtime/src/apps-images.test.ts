import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { AppCommands } from "./app-commands";
import { type EventRoutes, routeEvent } from "./apps-events";
import { AppInstances } from "./instances";
import { Owners } from "./owners";

const IMAGES = "endue.images";
const OTHER_PANE = "endue.images@2";

function imageInvocation(window?: string): BridgeEvent {
  return {
    event: "cmd.invoked",
    data: {
      id: "endue.images.zoom",
      invocationId: "invocation-1",
      caller: "agent:eris",
      args: { level: "fit", ...(window === undefined ? {} : { window }) },
    },
  };
}

it("delivers an Images command to the explicit pane instead of the last used pane", () => {
  const instances = new AppInstances();
  instances.add(IMAGES);
  instances.add(OTHER_PANE);
  instances.touch(IMAGES);
  const post = vi.fn();
  const refuse = vi.fn();
  const routes: EventRoutes = {
    stores: { before: (_, request) => request, after: (_, __, response) => response },
    bridge: new BridgeClient(browserStub({})),
    owners: new Owners(),
    instances,
    commands: { route: () => IMAGES, refuse } as unknown as EventRoutes["commands"],
    mounted: new Map([[IMAGES, { id: IMAGES, builtIn: true } as AppInfo]]),
    post,
  };
  const targeted = imageInvocation(`app:${OTHER_PANE}`);
  routeEvent(targeted, routes);
  expect(post).toHaveBeenLastCalledWith(OTHER_PANE, { type: "desk:event", event: targeted });

  const implicit = imageInvocation();
  routeEvent(implicit, routes);
  expect(post).toHaveBeenLastCalledWith(IMAGES, { type: "desk:event", event: implicit });

  instances.delete(OTHER_PANE);
  routeEvent(targeted, routes);
  routeEvent(imageInvocation("app:endue.player"), routes);
  expect(post).toHaveBeenCalledTimes(2);
  expect(refuse).toHaveBeenCalledTimes(2);
});

it("does not start an asleep provider to replace a named closed Images pane", async () => {
  const stub = browserStub({ "cmd.register": () => ({}), "cmd.answer": () => ({}) });
  const bridge = new BridgeClient(stub);
  const launch = vi.fn(async () => {});
  const post = vi.fn();
  const commands = new AppCommands(bridge, { launch, post });
  await commands.prepare([
    {
      id: IMAGES,
      builtIn: true,
      enabled: false,
      autoStart: true,
      revision: 1,
      manifest: {
        contributes: {
          commands: [{ id: "endue.images.zoom", title: "Images: Zoom", agent: true }],
        },
      },
    } as AppInfo,
  ]);
  routeEvent(imageInvocation(`app:${OTHER_PANE}`), {
    stores: { before: (_, request) => request, after: (_, __, response) => response },
    bridge,
    commands,
    post,
    owners: new Owners(),
    instances: new AppInstances(),
    mounted: new Map(),
  });
  expect(launch).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  expect(stub.log.at(-1)?.request).toMatchObject({
    method: "cmd.answer",
    params: { invocationId: "invocation-1", error: { code: "failed" } },
  });
});
