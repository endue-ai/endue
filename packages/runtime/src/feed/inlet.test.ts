// #1315 (JV-18): her promises reach the feed as told, so what was missed lists them.
import { describe, expect, it } from "vitest";
import { Feed } from "./feed";
import { feedInlet } from "./inlet";
import type { FeedItem } from "./types";

const T0 = Date.parse("2026-12-14T05:00:00Z");
const item: FeedItem = {
  key: "promise:p1",
  source: "promise",
  importance: "urgent",
  line: "빨래 꺼내라고 하셨던 시간이에요.",
  at: T0,
};

describe("the feed's inlet", () => {
  it("keeps what is put as told once the feed opened it, and nothing before or after", () => {
    const store = {};
    const feed = new Feed();
    feedInlet(store).put(item);
    expect(feed.list(T0)).toEqual([]);
    const close = feedInlet(store).open((it) => {
      if (feed.add(it) !== "quiet") feed.told(it);
    });
    feedInlet(store).put(item);
    expect(feed.list(T0).map((i) => i.key)).toEqual(["promise:p1"]);
    // Told: she does not say it again.
    expect(feed.due(T0)).toEqual([]);
    close();
    feedInlet(store).put({ ...item, key: "promise:p2" });
    expect(feed.list(T0)).toHaveLength(1);
    // Another desk's inlet is its own.
    expect(() => feedInlet({}).put(item)).not.toThrow();
  });
});
