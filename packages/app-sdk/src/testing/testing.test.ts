import { describe, expect, it } from "vitest";
import { BridgeCallError, defineUiApp } from "../index";
import { createTestHost } from "./index";

describe("createTestHost", () => {
  it("runs an app against a mock bridge, without a browser", async () => {
    const host = createTestHost({
      appId: "example.hello-ui",
      state: { count: 1 },
      handlers: { "perm.query": () => ({ grants: [] }) },
    });
    let answer: unknown;
    await defineUiApp(
      {
        async mount(ctx) {
          answer = await ctx.bridge.call("perm.query", {});
          const previous = ctx.state.get<{ count: number }>();
          ctx.state.set({ count: (previous?.count ?? 0) + 1 });
        },
      },
      host.transport,
    );
    await host.settle();
    expect(answer).toEqual({ grants: [] });
    expect(host.state).toEqual({ count: 2 });
    expect(host.calls.map((call) => call.method)).toEqual(["perm.query"]);
    expect(host.batches).toBe(1);
  });

  it("names the window the page is: its instance, the app id when the desk names none", async () => {
    const seen: Array<[string, string]> = [];
    for (const instance of [undefined, "example.hello-ui@2"]) {
      const host = createTestHost({
        appId: "example.hello-ui",
        ...(instance ? { instance } : {}),
      });
      await defineUiApp(
        { mount: (ctx) => void seen.push([ctx.appId, ctx.instance]) },
        host.transport,
      );
      await host.settle();
    }
    expect(seen).toEqual([
      ["example.hello-ui", "example.hello-ui"],
      ["example.hello-ui", "example.hello-ui@2"],
    ]);
  });

  it("answers unsupported for a method nobody serves", async () => {
    const host = createTestHost({ appId: "example.hello-ui" });
    let failure: unknown;
    await defineUiApp(
      {
        async mount(ctx) {
          await ctx.bridge
            .call("app.list", { scope: { permission: "app:manage" } })
            .catch((error: unknown) => {
              failure = error;
            });
        },
      },
      host.transport,
    );
    expect(failure).toBeInstanceOf(BridgeCallError);
    expect(failure).toMatchObject({ code: "unsupported", permission: undefined });
  });

  it("refuses a method the test names", async () => {
    const host = createTestHost({
      appId: "example.hello-ui",
      grants: [{ permission: "ui:surface" }],
      refuse: { "ui.surface.open": "unsupported" },
    });
    const ctx = await defineUiApp({ mount() {} }, host.transport);
    await expect(ctx.surface.open("main")).rejects.toMatchObject({ code: "unsupported" });
    expect(host.surfaces).toEqual([]);
  });

  it("lets the test act as the desk or another caller", async () => {
    const host = createTestHost({
      appId: "example.hello-ui",
      grants: [{ permission: "ui:notify" }],
    });
    await defineUiApp({ mount() {} }, host.transport);
    await host.call("log.write", { level: "info", message: "hi" }, "example.b");
    expect(host.logged).toMatchObject([{ channel: "example.b", message: "hi" }]);
    await expect(host.call("perm.query", {})).resolves.toEqual({ grants: [] });
    expect(host.grants).toMatchObject([{ permission: { permission: "ui:notify" } }]);
    expect(host.calls).toEqual([]);
  });

  it("delivers events the test emits", async () => {
    const host = createTestHost({ appId: "endue.sidebar" });
    const seen: string[] = [];
    await defineUiApp(
      {
        mount(ctx) {
          ctx.bridge.onEvent((event) => seen.push(event.event));
        },
      },
      host.transport,
    );
    host.emit({
      event: "app.changed",
      data: { app: "example.a", change: "disabled", revision: 1 },
    });
    expect(seen).toEqual(["app.changed"]);
  });

  it("serves fs.read ranges and fs.url from the files it is given", async () => {
    const scope = { permission: "fs:read" as const, paths: ["~/Music/**"] };
    const song = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0xff, 0xfb]);
    const host = createTestHost({
      appId: "example.player",
      grants: [scope],
      files: { "~/Music/song.mp3": song },
    });
    let header: unknown;
    let url: unknown;
    await defineUiApp(
      {
        async mount(ctx) {
          const path = "~/Music/song.mp3";
          const range = { path, encoding: "base64" as const, offset: 0, length: 3, scope };
          header = await ctx.bridge.call("fs.read", range);
          url = await ctx.bridge.call("fs.url", { path, scope });
        },
      },
      host.transport,
    );
    await host.settle();
    expect(header).toEqual({ content: "SUQz", encoding: "base64", size: 8 });
    expect(url).toEqual({
      url: "data:audio/mpeg;base64,SUQzBAAA//s=",
      size: 8,
      type: "audio/mpeg",
    });
  });
});
