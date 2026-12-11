// Mounts endue.system on the SDK's test host: system.* answered as desk-core answers it on its fake
// (volume 50, light, on battery), each call kept with its params, and a view that keeps every state
// it was asked to draw. The SDK is imported by its workspace path.
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { createApp } from "../ui/app.js";
import type { State } from "../ui/system.js";
import { catalogs } from "./say";

export type Call = { method: string; params: Record<string, unknown> };

export async function mount() {
  const calls: Call[] = [];
  let now: State = {
    volume: 50,
    muted: false,
    appearance: "light",
    power: { battery: true, charge: 64, charging: false, minutesLeft: 190 },
  };
  const kept =
    (method: string, answer: (params: Record<string, unknown>) => unknown) =>
    (params: Record<string, unknown>) => {
      calls.push({ method, params });
      return answer(params);
    };
  const handlers = {
    "system.state": kept("system.state", () => now),
    "system.set": kept("system.set", (p) => {
      const { scope: _scope, ...fields } = p;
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
