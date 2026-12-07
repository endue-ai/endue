// Following the index: the page hears its own subscription alone, counts the conversations once for
// what came together, and leaves no subscription behind when the desk puts it to sleep.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ItemChange } from "../../../packages/bridge/src/index";
import { initialState } from "../ui/state.js";
import { createSync, STAYED_MS } from "../ui/sync.js";
import { at, chat, DISCORD } from "./chat-fixtures";
import { mount, NOW } from "./harness";

const said = (n: number): ItemChange => ({
  change: "upserted",
  item: chat(DISCORD, {
    id: `d-9${n}`,
    receivedAt: at(30, "09:00"),
    unread: true,
    body: `Message ${n}`,
    raw: { workspace: "Gamers", channel: "G1", channelName: "raids" },
  }),
});

afterEach(() => vi.useRealTimers());

describe("following the index", () => {
  it("counts the conversations once for a hundred messages that came together", async () => {
    let hear = (_changes: ItemChange[]) => {};
    const load = { recount: vi.fn(), ofPlatform: () => true };
    const render = vi.fn();
    const sync = createSync({
      state: initialState(NOW),
      actions: {
        subscribe: async (_query: unknown, listener: typeof hear) => {
          hear = listener;
          return () => {};
        },
        notify: async () => {},
      },
      load,
      surface: { onUnload: () => () => {} },
      say: () => {},
      render,
    } as never);
    await sync.follow();
    hear(Array.from({ length: 100 }, (_, n) => said(n)));
    expect(load.recount).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("does not hear a subscription an earlier page made", async () => {
    const m = await mount();
    const drawn = m.view.sidebars.length;
    const changes = [said(1)];
    m.host.emit({ event: "data.changed", data: { subscriptionId: "dsub-99", changes } });
    await m.settle();
    expect(m.view.sidebars).toHaveLength(drawn);
    m.host.emit({ event: "data.changed", data: { subscriptionId: "dsub-1", changes } });
    await m.settle();
    expect(m.view.nav()[0]).toBe("Gamers: #raids(2/0)");
  });

  it("ends its subscription before the desk unloads the page; one that stays catches up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const m = await mount();
    await m.host.surfaceState();
    expect(m.params("data.unsubscribe")).toEqual([{ subscriptionId: "dsub-1" }]);
    const { item } = said(1) as Extract<ItemChange, { change: "upserted" }>;
    m.index.upsert(item);
    await m.settle();
    expect(m.view.nav()[0]).toBe("Gamers: #raids(1/0)");
    await vi.advanceTimersByTimeAsync(STAYED_MS);
    await m.settle();
    expect(m.params("data.subscribe")).toHaveLength(2);
    expect(m.view.nav()[0]).toBe("Gamers: #raids(2/0)");
  });
});
