// An update that renames an app, as a sketch Eris keeps under a new name (ADR 0807), retitles its
// open windows: the host takes the app's manifest from the list again.
import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { AppHost } from "./apps";

const surfaces = (title: string) => [{ id: "main", title, placement: "center" as const }];
const sketch = (revision: number, name: string): AppInfo => ({
  id: "local.sketch-rain",
  status: "ready",
  enabled: true,
  builtIn: false,
  revision,
  manifest: {
    id: "local.sketch-rain",
    name,
    version: "0.1.0",
    kind: "ui",
    entry: "index.html",
    surfaces: surfaces(name),
  },
});

it("an update that renames an app retitles its open windows", async () => {
  const apps = [sketch(1, "Rain")];
  const stub = browserStub({ "app.list": () => ({ apps }) });
  const titles: Array<[string, string, string]> = [];
  const host = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
      open() {},
      close() {},
      reload() {},
      frame: () => null,
      retitle: (key, title, was) => titles.push([key, title, was]),
    },
    { url: (id, path, revision) => `${id}|${path}|${revision}` },
  );
  await host.start();
  apps[0] = sketch(2, "Rain this week");
  const data = { app: "local.sketch-rain", change: "updated", revision: 2 };
  stub.emit({ event: "app.changed", data } as BridgeEvent);
  await vi.waitFor(() =>
    expect(titles).toContainEqual(["local.sketch-rain", "Rain this week", "Rain"]),
  );
});
