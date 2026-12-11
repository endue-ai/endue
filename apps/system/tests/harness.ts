// Mounts endue.system on the SDK's test host: system.* answered as desk-core answers it on its fake
// (volume 50, light, on battery), each call kept with its params, and a view that keeps every state
// it was asked to draw. The SDK is imported by its workspace path.

import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/adapters";
import { createApp } from "../ui/app.js";
import type { State } from "../ui/system.js";
import { catalogs } from "./say";

export type Call = { method: string; params: Record<string, unknown> };

/** `lacking`: the system.set fields the system has no way for, answered `unsupported`. */
export async function mount(lacking: string[] = []) {
  const calls: Call[] = [];
  let now: State = {
    volume: 50,
    muted: false,
    appearance: "light",
    power: { battery: true, charge: 64, charging: false, minutesLeft: 190 },
  };
  const radios = {
    wifi: { on: true, network: "Home" },
    bluetooth: { on: true, devices: [{ name: "AirPods", connected: true }] },
  };
  const kept =
    (method: string, answer: (params: Record<string, unknown>) => unknown) =>
    (params: Record<string, unknown>) => {
      calls.push({ method, params });
      return answer(params);
    };
  const handlers = {
    "system.state": kept("system.state", (p) => (p.radios ? { ...now, ...radios } : now)),
    "system.set": kept("system.set", (p) => {
      const { scope: _scope, invocationId: _id, ...fields } = p;
      if (Object.keys(fields).some((f) => lacking.includes(f)))
        throw new StubError("unsupported", "no supported way", undefined);
      now = { ...now, ...(fields as Partial<State>) };
      return now;
    }),
    "system.act": kept("system.act", () => ({ done: true })),
    "ui.notify": kept("ui.notify", () => ({ notificationId: "n-1" })),
  };
  const shown: State[] = [];
  const said: string[] = [];
  const view = { show: (s: State) => shown.push(s), status: (text: string) => said.push(text) };
  const host: TestHost = createTestHost({
    appId: "endue.system",
    messages: { folder: "messages", catalogs },
    handlers: handlers as never,
    callers: { "agent:eris": [{ permission: "cmd:invoke", ids: ["endue.system.*"] }] },
  });
  let app: ReturnType<typeof createApp> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        app = createApp(ctx as never, view);
        await app.ready;
      },
    },
    host.transport,
  );
  await host.settle();
  if (!app) throw new Error("endue.system did not mount");
  const of = (method: string) => calls.filter((c) => c.method === method);
  /** Run a command as `caller`, the way an agent's tool call reaches the app; its answer. */
  const invokeAs = async (caller: string, id: string, args: Record<string, unknown> = {}) => {
    const scope = { permission: "cmd:invoke" as const, ids: [id] };
    const { invocationId } = await host.call("cmd.invoke", { id, args, scope }, caller);
    await host.settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await host.settle();
    return invocationId as string;
  };
  return { host, app, calls, of, invokeAs, shown, said, state: () => now };
}
