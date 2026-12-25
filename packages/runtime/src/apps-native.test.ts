// Native apps (#59, ADR 0154): a native app's window is a window like a UI app's, on a desk
// whose compositor draws it from the app's own process; a desk without one leaves it out.
import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { AppHost } from "./apps";
import type { SurfaceSpec } from "./surfaces";

const NATIVE = {
  id: "example.native-wgpu",
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 3,
  manifest: {
    id: "example.native-wgpu",
    name: "Native wgpu",
    version: "0.1.0",
    kind: "native",
    native: { binaries: { "macos-aarch64": "bin/macos-aarch64/app-native-wgpu" } },
    surfaces: [{ id: "main", title: "Native wgpu", placement: "center" }],
  },
} as AppInfo;

async function opened(native: boolean | undefined) {
  const stub = browserStub({ "app.list": () => ({ apps: [NATIVE] }) });
  const specs: SurfaceSpec[] = [];
  const reloads: string[] = [];
  const host = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
      open: (spec) => specs.push(spec),
      close() {},
      reload: (_id, src) => reloads.push(src),
      frame: () => null,
    },
    {
      url: (id, path, revision, surface) => `${surface}|${id}|${path}|${revision}`,
      ...(native === undefined ? {} : { native }),
    },
  );
  await host.start();
  return { host, specs, stub, reloads };
}

describe("AppHost native apps (#59)", () => {
  it("mounts a native app's first surface where the compositor hosts native apps", async () => {
    const { host, specs } = await opened(true);
    expect(host.mounted()).toEqual(["example.native-wgpu"]);
    // No entry: the surface's document names the surface's own host, at its revision.
    expect(specs).toEqual([
      expect.objectContaining({
        id: "example.native-wgpu",
        title: "Native wgpu",
        surface: "main",
        src: "main|example.native-wgpu||3",
      }),
    ]);
  });

  it("loads a native app's frame again when its files change, so the desk starts the new program", async () => {
    const { stub, reloads } = await opened(true);
    const data = { app: "example.native-wgpu", change: "updated", revision: 4 };
    stub.emit({ event: "app.changed", data } as BridgeEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reloads).toEqual(["main|example.native-wgpu||4"]);
  });

  it("leaves native apps out of a desk that cannot draw them", async () => {
    for (const native of [false, undefined]) {
      const { host, specs } = await opened(native);
      expect(host.mounted()).toEqual([]);
      expect(specs).toEqual([]);
      await expect(host.launch("example.native-wgpu")).rejects.toThrow(/No launchable app/);
    }
  });
});
