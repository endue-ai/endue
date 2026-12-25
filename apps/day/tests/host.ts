// The Today card on the SDK's test host: an index holding only the items a test puts in (the stub's
// sample items taken out), the app's grants, and the desk commands the card invokes, recorded.

import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import {
  type DataReadPermission,
  fixtureItems,
  type Item,
} from "../../../packages/bridge/src/index";
import { catalogs } from "./say";

type Ctx = Parameters<Parameters<typeof defineUiApp>[0]["mount"]>[0];

/** A host whose index holds `items`; `read` narrows the data:read grant (all three kinds by default). */
export async function hostWith(
  items: Item[],
  read: Partial<DataReadPermission> = {},
  /** `fails`: the desk's commands that refuse, once they were asked nothing (the start's look). */
  options: { morning?: boolean; fails?: string[] } = {},
) {
  const failing = (id: string, args: unknown) => {
    if (options.fails?.includes(id) && (id !== "desk.day.morning" || "on" in Object(args)))
      throw new Error("the desk is asleep");
  };
  const ran: { id: string; args: unknown }[] = [];
  let morning = options.morning ?? true;
  const host = createTestHost({
    appId: "endue.day",
    messages: { folder: "messages", catalogs },
    grants: [
      { permission: "data:read", kinds: ["event", "task", "message"], ...read },
      {
        permission: "cmd:invoke",
        ids: ["desk.day.morning", "desk.today.open", "desk.connectors.open"],
      },
    ],
    commands: {
      "desk.day.morning": (args) => {
        ran.push({ id: "desk.day.morning", args });
        failing("desk.day.morning", args);
        const on = (args as { on?: unknown }).on;
        if (typeof on === "boolean") morning = on;
        return { on: morning };
      },
      "desk.today.open": (args) => {
        ran.push({ id: "desk.today.open", args });
        failing("desk.today.open", args);
        return {};
      },
      "desk.connectors.open": (args) => {
        ran.push({ id: "desk.connectors.open", args });
        return {};
      },
    },
  });
  for (const item of fixtureItems()) host.remove(item.source, item.id);
  for (const item of items) host.upsert(item);
  let ctx: Ctx | undefined;
  defineUiApp(
    {
      mount(mounted) {
        ctx = mounted;
      },
    },
    host.transport,
  );
  await host.settle();
  if (!ctx) throw new Error("endue.day did not mount");
  await ctx.messages.ready;
  return { host, ctx, data: ctx.data, ran };
}
