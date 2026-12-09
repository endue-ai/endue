// What the desk and its DevTools say of its pages, for the table of what each process holds
// (lib/holders.ts, #932). DevTools does not say which process a page is in, so each page marks a trace
// of the whole browser, where every event has its process.
import { dumpsOf, MARK, type Page, pidsOf, type TraceEvent } from "../lib/holders";
import { browserSession, session, type Target, targets, until } from "./devtools";
import { DeskSocket, socketPath } from "./socket";

/** A page's marks, and the one dump of every process's memory that is asked for. */
const TRACE = {
  includedCategories: ["blink.user_timing", "disabled-by-default-memory-infra"],
  excludedCategories: ["*"],
  memoryDumpConfig: { triggers: [] },
};
const TRACE_END_MS = 20_000;

/** Every page of the desk on `port`, its process and its heaps, and what each process holds. */
export async function pagesOf(port: number) {
  const browser = await browserSession(port);
  try {
    const events: TraceEvent[] = [];
    let ended = false;
    browser.on("Tracing.dataCollected", ({ value }) => events.push(...(value as TraceEvent[])));
    browser.on("Tracing.tracingComplete", () => {
      ended = true;
    });
    await browser.send("Tracing.start", { traceConfig: TRACE });
    // Before the first session on a page, which costs memory in the page's process.
    await browser.send("Tracing.requestMemoryDump", { levelOfDetail: "light" });
    const pages: Page[] = [];
    for (const target of await targets(port)) pages.push(await asked(target));
    await browser.send("Tracing.end");
    if (!(await until(TRACE_END_MS, () => ended))) throw new Error("the trace did not end");
    const pids = pidsOf(events);
    return {
      pages: pages.map((page) => ({ ...page, pid: pids.get(page.id) })),
      dumps: dumpsOf(events),
    };
  } finally {
    browser.close();
  }
}

/** A page, which marks the trace and says what its heaps hold; nothing more of one that is gone. */
async function asked({ id, parentId, type, url, title, ...target }: Target): Promise<Page> {
  const page: Page = { id, parentId, type, url, title };
  try {
    const { send, evaluate, close } = await session({ url, ...target });
    try {
      const mark = JSON.stringify(MARK + id);
      await evaluate(`performance.mark(${mark}), performance.clearMarks(${mark})`);
      const isolate = await send("Runtime.getIsolateId");
      const heap = await send("Runtime.getHeapUsage");
      // A worker has no DOM to ask about.
      const dom = await send("Memory.getDOMCounters").catch((): Record<string, unknown> => ({}));
      return {
        ...page,
        isolate: isolate.id as string,
        scriptBytes: heap.usedSize as number,
        blinkBytes: heap.embedderHeapUsedSize as number,
        nodes: dom.nodes as number | undefined,
      };
    } finally {
      close();
    }
  } catch (error) {
    console.warn(`${url} said nothing of its memory: ${error}`);
    return page;
  }
}

/** The surfaces the desk under `home` lists. */
export async function listed(home: string) {
  const desk = await DeskSocket.connect(socketPath(home));
  try {
    const answer = await desk.run("desk.inspect.open", { section: "surfaces" });
    return (answer as { surfaces: { id: string; placement: string; visible: boolean }[] }).surfaces;
  } finally {
    desk.close();
  }
}
