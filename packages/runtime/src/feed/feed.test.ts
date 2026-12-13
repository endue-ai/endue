// Eris's feed keeps what may matter, once per thing, on this computer (ADR 0625, #1273).
import { describe, expect, it } from "vitest";
import { Feed } from "./feed";
import { DAY_MS, type FeedItem } from "./types";

const T0 = new Date(2026, 11, 14, 9).getTime();
const MIN = 60_000;

const item = (key: string, over: Partial<FeedItem> = {}): FeedItem => ({
  key,
  source: "calendar",
  importance: "high",
  line: `${key}.`,
  at: T0,
  ...over,
});

describe("Eris's feed", () => {
  it("merges repeats by key", () => {
    const feed = new Feed();
    expect(feed.add(item("calendar:a"))).toBe("new");
    expect(feed.add(item("calendar:a", { line: "Standup in 5 min.", at: T0 + MIN }))).toBe(
      "merged",
    );
    expect(feed.list(T0 + MIN).map((i) => i.line)).toEqual(["Standup in 5 min."]);
    // A repeat she already told is not due again; one that comes back more important is.
    feed.told(feed.list(T0)[0] as FeedItem);
    feed.add(item("calendar:a", { at: T0 + 2 * MIN }));
    expect(feed.due(T0 + 2 * MIN)).toEqual([]);
    feed.add(item("calendar:a", { importance: "urgent", at: T0 + 3 * MIN }));
    expect(feed.due(T0 + 3 * MIN).map((i) => i.importance)).toEqual(["urgent"]);
  });

  it("keeps a dismissed item quiet until it ends", () => {
    const feed = new Feed();
    feed.add(item("calendar:b", { until: T0 + 30 * MIN }));
    feed.dismiss("calendar:b", T0);
    expect(feed.list(T0)).toEqual([]);
    expect(feed.add(item("calendar:b", { at: T0 + 10 * MIN }))).toBe("quiet");
    expect(feed.add(item("calendar:b", { at: T0 + 31 * MIN }))).toBe("new");
    // A snoozed one comes back once its time is up.
    feed.add(item("battery", { source: "system", until: T0 + DAY_MS }));
    feed.snooze("battery", T0, 15 * MIN);
    expect(feed.due(T0 + 14 * MIN).map((i) => i.key)).not.toContain("battery");
    expect(feed.due(T0 + 15 * MIN).map((i) => i.key)).toContain("battery");
  });

  it("counts what she said today against the daily limit", () => {
    const feed = new Feed();
    expect(feed.maySpeak(T0, 2)).toBe(true);
    feed.spoke(T0);
    feed.spoke(T0 + MIN);
    expect(feed.maySpeak(T0 + 2 * MIN, 2)).toBe(false);
    expect(feed.maySpeak(T0, 0)).toBe(false);
    // A new local day starts the count again.
    expect(feed.maySpeak(T0 + DAY_MS, 2)).toBe(true);
  });

  it("keeps the feed across a restart", () => {
    const feed = new Feed();
    feed.add(item("mail:x", { source: "mail" }));
    feed.add(item("notice:y", { source: "fleet", importance: "urgent" }));
    feed.dismiss("mail:x", T0);
    feed.spoke(T0);
    const kept = JSON.parse(JSON.stringify(feed.toJSON()));
    const again = new Feed(kept);
    expect(again.list(T0).map((i) => i.key)).toEqual(["notice:y"]);
    expect(again.add(item("mail:x", { source: "mail", at: T0 + MIN }))).toBe("quiet");
    expect(again.maySpeak(T0, 1)).toBe(false);
    // What is not a kept feed reads as an empty one.
    expect(new Feed("nonsense").list(T0)).toEqual([]);
    expect(new Feed({ items: [{ nope: 1 }] }).list(T0)).toEqual([]);
  });

  it("forgets what ended", () => {
    const feed = new Feed();
    feed.add(item("calendar:c", { until: T0 + MIN }));
    feed.add(item("disk", { source: "system" }));
    feed.prune(T0 + 2 * MIN);
    expect(feed.list(T0 + 2 * MIN).map((i) => i.key)).toEqual(["disk"]);
    feed.prune(T0 + DAY_MS + MIN);
    expect(feed.toJSON().items).toEqual([]);
  });
});
