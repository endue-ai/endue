// What the app's own streams do while nobody sees the page: `docker stats` and `docker events` once
// ran on for a day after the pages that started them were gone.
import { describe, expect, it } from "vitest";
import { STAYED_MS } from "../ui/rest.js";
import { DB_ID, WEB_ID } from "./fixtures";
import { engine, type Mounted, mount } from "./harness";

/** A page whose visibility the test sets. */
function fakePage(hidden = false) {
  const shown: Array<() => void> = [];
  const gone: Array<() => void> = [];
  return {
    hidden: () => hidden,
    onShown: (fn: () => void) => shown.push(fn),
    onHidden: (fn: () => void) => gone.push(fn),
    hide() {
      hidden = true;
      for (const fn of gone) fn();
    },
    show() {
      hidden = false;
      for (const fn of shown) fn();
    },
  };
}

const script = engine({ stats: { hang: true }, logs: { hang: true } });
const init = { "endue.docker.stats-interval": 1 };
const id = (m: Mounted, sub: string) => m.docker.last(sub)?.procId ?? "";
const killed = (m: Mounted) => m.docker.killed.map((k) => k.procId);
const kept = (m: Mounted) => (m.host.state as { streams: string[] }).streams;

describe("a page out of sight", () => {
  it("streams no resource use and reads nothing again, and catches up when it shows", async () => {
    const page = fakePage();
    const m = await mount({ page, script, init });
    const stats = id(m, "stats");
    expect(kept(m)).toEqual([id(m, "events"), stats]);
    page.hide();
    await m.settle();
    expect(killed(m)).toEqual([stats]);
    expect(kept(m)).toEqual([id(m, "events")]);
    const before = m.docker.calls.length;
    for (let i = 0; i < 20; i++) {
      m.docker.write(
        id(m, "events"),
        `${JSON.stringify({ Type: "container", Action: "start", Actor: { ID: WEB_ID } })}\n`,
      );
      m.clock.advance(1_000);
      await m.settle();
    }
    expect(m.docker.calls.length).toBe(before);
    page.show();
    m.clock.advance(1_000);
    await m.settle();
    expect(m.docker.of("stats")).toHaveLength(2);
    expect(m.docker.calls.slice(before).filter((c) => c.args[0] === "ps")).toHaveLength(1);
  });

  it("takes a followed log up again after the last line read, without saying it ended", async () => {
    const page = fakePage();
    const m = await mount({ page, script });
    await m.host.invoke("endue.docker.logs", { container: DB_ID });
    await m.settle();
    const first = id(m, "logs");
    m.docker.write(first, "2026-10-31T06:00:00Z one\n2026-10-31T06:00:01Z two\n");
    await m.settle();
    page.hide();
    await m.settle();
    expect(killed(m)).toContain(first);
    expect(m.view.logViews.at(-1)).toMatchObject({ running: true, follow: true, ended: "" });
    page.show();
    await m.settle();
    const args = m.docker.last("logs")?.args ?? [];
    expect(args[args.indexOf("--since") + 1]).toBe("2026-10-31T06:00:01Z");
    // docker answers the line of that time again.
    m.docker.write(id(m, "logs"), "2026-10-31T06:00:01Z two\n2026-10-31T06:00:02Z three\n");
    await m.settle();
    expect(m.view.logViews.at(-1)?.lines.map((l) => l.text)).toEqual(["one", "two", "three"]);
  });
});

describe("a page put to sleep", () => {
  it("leaves no stream running, and follows the engine again if it stays after all", async () => {
    const page = fakePage();
    const m = await mount({ page, script, init });
    const events = id(m, "events");
    page.hide();
    await m.host.surfaceState();
    await m.settle();
    expect(killed(m)).toContain(events);
    expect(kept(m)).toEqual([]);
    page.show();
    await m.settle();
    expect(id(m, "events")).not.toBe(events);
    expect(kept(m)).toContain(id(m, "events"));
  });

  it("follows the engine again when it was in sight as it was asked", async () => {
    const m = await mount({ page: fakePage(), script });
    await m.host.surfaceState();
    await m.settle();
    expect(kept(m)).toEqual([]);
    m.clock.advance(STAYED_MS);
    await m.settle();
    expect(m.docker.of("events")).toHaveLength(2);
  });
});

describe("a page after one that closed", () => {
  it("ends the streams that one left, and nothing else", async () => {
    const m = await mount({ script, state: { view: "overview", streams: ["p-7", "p-9"] } });
    expect(killed(m)).toEqual(["p-7", "p-9"]);
    expect(kept(m)).toEqual([id(m, "events")]);
  });

  it("never counts a command the person ran among its streams", async () => {
    const m = await mount({ script: engine({ pull: { hang: true } }) });
    const pull = m.host.invoke("endue.docker.pull", { image: "redis:7" }).catch(() => {});
    await m.settle();
    expect(id(m, "pull")).not.toBe("");
    expect(kept(m)).toEqual([id(m, "events")]);
    m.docker.exit(id(m, "pull"), 0);
    await pull;
  });
});
