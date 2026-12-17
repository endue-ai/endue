import { describe, expect, it } from "vitest";
import { offersFor } from "../eris/offer";
import { watchClosed } from "../eris-context/closed";
import { mountClosingAsk } from "./ask";
import { closeSpare, mountClosing, reopen } from "./close";
import { CLOSE, defineClosingCommands, REOPEN } from "./close-commands";
import { islandDesk, row, task, tr } from "./fixtures";
import { islandsOf } from "./model";
import { mountIslands } from "./mount";
import { ISLANDS_CLOSING } from "./settings";
import { DONE_WITH_MS } from "./spare";

// She closes the windows her work is done with (ADR 0802), on the real window manager: a window
// her tool opened and only looked in closes a while after that work was done, the person's window
// keeps the keys, and what she closed comes back into its island.
async function desk(closing?: "ask" | "tell" | "quiet") {
  const d = await islandDesk();
  if (closing) d.settings.set(ISLANDS_CLOSING, closing);
  const log = watchClosed(d.ctx);
  await log.ready;
  mountIslands(d.ctx);
  mountClosing(d.ctx);
  defineClosingCommands(d.ctx);
  /** The request ended: every place of it done, `made` where she made something. */
  const end = (apps: string[], made: string[] = []) =>
    d.tasks(
      task(
        1,
        apps.map((app) => row(app, "done", made.includes(app) ? { made: true } : {})),
        { state: "done", endedAt: d.clock.now() },
      ),
    );
  /** Her tool looks something up in `app`, whose window opens, and the request ends. */
  const looked = async (app: string) => {
    d.tasks(task(1, [row(app)]));
    await d.open(app);
    await d.settle();
    end([app]);
    await d.settle();
  };
  /** The windows open on the desk. */
  const ids = () => d.store.get().wm.ids;
  const cards = () => islandsOf(d.store.get(), tr, d.clock.now());
  return { ...d, log, end, looked, ids, cards };
}

describe("a window her work is done with", () => {
  it("closes a while after the request ended, and the card says so", async () => {
    const d = await desk();
    d.tasks(task(1, [row("endue.browser"), row("endue.docs")]));
    await d.open("endue.browser");
    await d.open("endue.docs");
    await d.settle();
    // While she works nothing closes: she may come back to the window.
    d.tasks(task(1, [row("endue.browser", "done"), row("endue.docs")]));
    d.clock.advance(DONE_WITH_MS * 3);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
    d.end(["endue.browser", "endue.docs"], ["endue.docs"]);
    d.clock.advance(DONE_WITH_MS - 100);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
    d.clock.advance(200);
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
    // The window where she made something is the result: it stays, and the keys stay put.
    expect(d.ids()).toContain("endue.docs");
    expect(d.store.get().focused).toBe("notes");
    const { closed } = d.store.get().islands;
    expect(closed).toMatchObject([{ id: "endue.browser", line: 1, app: "endue.browser" }]);
    const [card] = d.cards();
    expect(card?.closed).toEqual(["endue.browser"]);
    expect(card?.rows.map((r) => r.key)).toEqual(["app:endue.docs"]);
  });

  it("stays when she made something there, when it holds unsaved changes, and once the person used it", async () => {
    const d = await desk();
    d.tasks(task(1, [row("endue.browser"), row("endue.docs"), row("endue.mail")]));
    await d.open("endue.browser");
    await d.open("endue.docs");
    await d.open("endue.mail");
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "endue.mail" }]);
    await d.settle();
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    d.unsaved("endue.browser");
    d.end(["endue.browser", "endue.docs", "endue.mail"], ["endue.docs"]);
    await d.settle();
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).toEqual(expect.arrayContaining(["endue.browser", "endue.docs", "endue.mail"]));
    expect(d.store.get().islands.closed).toEqual([]);
    // Saved, the window she only looked in goes.
    d.buffers.update("endue.browser:draft", { modified: false });
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
  });

  it("stays open while a task that goes on from the request is at work", async () => {
    const d = await desk();
    await d.looked("endue.browser");
    const first = d.store.get().erisTasks[0];
    if (!first) throw new Error("no task");
    const next = task(2, [row("endue.notes")], { follows: 1 });
    d.tasks(first, next);
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
    d.tasks(first, { ...next, state: "done", endedAt: d.clock.now(), steps: [] });
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
  });

  it("closes without a word on the card when she is to close quietly", async () => {
    const d = await desk("quiet");
    await d.looked("endue.browser");
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
    expect(d.store.get().islands.closed).toMatchObject([{ id: "endue.browser", quiet: true }]);
    expect(d.cards()).toEqual([]);
  });

  it("closes none with the islands off", async () => {
    const d = await desk();
    await d.looked("endue.browser");
    d.settings.set("desk.islands.on", false);
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
  });
});

describe("asked first", () => {
  it("lists what her work is done with and closes it on the person's word", async () => {
    const d = await desk("ask");
    await d.looked("endue.browser");
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
    expect(d.store.get().islands.spare).toEqual(["endue.browser"]);
    expect(d.cards()[0]?.spare).toEqual(["endue.browser"]);
    await d.commands.run(CLOSE, { island: 1 });
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
    expect(d.store.get().islands.spare).toEqual([]);
    expect(d.cards()[0]?.closed).toEqual(["endue.browser"]);
  });

  it("has her ask once when the work ended, and yes closes them", async () => {
    const d = await desk("ask");
    mountClosingAsk(d.ctx, { speak: () => null });
    d.tasks(task(1, [row("endue.browser")]));
    await d.open("endue.browser");
    await d.open("endue.browser@2");
    await d.settle();
    expect(d.said).toEqual([]);
    d.end(["endue.browser"]);
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.said).toEqual(["Shall I close the 2 windows this work is done with?"]);
    const offer = offersFor(d.store).pending(d.clock.now());
    expect(offer?.id).toBe("islands.close.1");
    await offer?.yes();
    await d.settle();
    expect(d.ids()).toEqual(["notes"]);
    // One question per request.
    expect(d.said).toHaveLength(1);
  });

  it("closes every window her work opened there when told to close them all", async () => {
    const d = await desk("ask");
    d.tasks(task(1, [row("endue.browser"), row("endue.docs")]));
    await d.open("endue.browser");
    await d.open("endue.docs");
    await d.settle();
    d.end(["endue.browser", "endue.docs"], ["endue.docs"]);
    await d.settle();
    await closeSpare(d.ctx, 1, true);
    await d.settle();
    expect(d.ids()).toEqual(["notes"]);
  });
});

describe("what she closed", () => {
  it("comes back into its island, the person's from then on", async () => {
    const d = await desk();
    await d.looked("endue.browser");
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.ids()).not.toContain("endue.browser");
    const back = await reopen(d.ctx, 1);
    await d.settle();
    expect(back).toEqual(["endue.browser"]);
    const s = d.store.get();
    expect(s.wm.ids).toContain("endue.browser");
    expect(s.islands.owned["endue.browser"]).toMatchObject({ line: 1, kept: true });
    expect(s.islands.closed).toEqual([]);
    expect(s.islands.away).toMatchObject({ line: 1 });
    // She does not close it again.
    d.clock.advance(DONE_WITH_MS * 2);
    await d.settle();
    expect(d.ids()).toContain("endue.browser");
  });

  it("comes back by word, and says so when there is nothing to bring back", async () => {
    const d = await desk();
    await expect(d.commands.run(REOPEN)).rejects.toThrow("no closed window");
    await d.looked("endue.browser");
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    await expect(d.commands.run(REOPEN, { island: 1 })).resolves.toEqual({
      windows: ["endue.browser"],
    });
    await expect(d.commands.run(CLOSE)).rejects.toThrow("no window to close");
  });

  it("is forgotten once its line leaves the task list", async () => {
    const d = await desk();
    await d.looked("endue.browser");
    d.clock.advance(DONE_WITH_MS + 100);
    await d.settle();
    expect(d.store.get().islands.closed).toHaveLength(1);
    d.tasks();
    await d.settle();
    expect(d.store.get().islands.closed).toEqual([]);
  });
});
