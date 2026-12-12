// What becomes an item of Eris's feed, and in which words (ADR 0625, #1273).
import type { EventItem, MessageItem } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { Notice } from "../notify";
import {
  BATTERY,
  batteryItem,
  bytesText,
  DISK,
  diskItem,
  mailItem,
  meetingItem,
  noticeItem,
} from "./rules";

const NOW = Date.parse("2026-12-14T00:50:00Z");
const SOURCE = { connector: "desk.calendar", instance: "default" };
const GB = 1_000_000_000;

const event = (over: Partial<EventItem> = {}): EventItem => ({
  id: "e-1",
  source: SOURCE,
  kind: "event",
  title: "Design review",
  updatedAt: "2026-12-13T00:00:00Z",
  start: "2026-12-14T01:00:00Z",
  end: "2026-12-14T02:00:00Z",
  ...over,
});

const mail = (over: Partial<MessageItem> = {}): MessageItem => ({
  id: "m-1",
  source: { connector: "acme.imap", instance: "work" },
  kind: "message",
  title: "Lunch?",
  updatedAt: "2026-12-14T00:40:00Z",
  from: { name: "Mina Park", email: "mina@example.com" },
  receivedAt: "2026-12-14T00:40:00Z",
  unread: true,
  ...over,
});

const notice = (over: Partial<Notice> = {}): Notice => ({
  id: "n-1",
  caller: "endue.usage",
  title: "Claude reaches its weekly limit around 18:00",
  level: "warning",
  at: 0,
  held: false,
  ...over,
});

describe("the feed's rules", () => {
  it("a meeting within the lead is one line with its link to open", () => {
    const zoom = "https://example.zoom.us/j/123?pwd=abc";
    const item = meetingItem(event({ location: zoom }), NOW, 10, "ko");
    expect(item?.line).toBe("10분 뒤에 ‘Design review’ 일정이 있어요.");
    expect(item?.step).toEqual({ ask: "회의 링크 열까요?", open: zoom });
    expect(item?.importance).toBe("high");
    // Without a room, Today opens.
    const plain = meetingItem(event(), NOW, 10, "en");
    expect(plain?.line).toBe("Design review starts in 10 min.");
    expect(plain?.step).toEqual({
      ask: "Shall I open today's schedule?",
      command: "desk.today.open",
    });
    // Too far ahead, all-day, or long started: nothing.
    expect(meetingItem(event(), NOW, 5, "en")).toBeUndefined();
    expect(meetingItem(event({ allDay: true }), NOW, 10, "en")).toBeUndefined();
    expect(meetingItem(event({ start: "2026-12-14T00:30:00Z" }), NOW, 10, "en")).toBeUndefined();
    // Starting now.
    const now = meetingItem(event({ start: "2026-12-14T00:50:00Z" }), NOW, 10, "en");
    expect(now?.line).toBe("Design review is starting now.");
  });

  it("only important mail is told", () => {
    expect(mailItem(mail(), [], NOW, "en")).toBeUndefined();
    expect(
      mailItem(mail({ unread: false, raw: { flagged: true } }), [], NOW, "en"),
    ).toBeUndefined();
    const flagged = mailItem(mail({ raw: { flagged: true } }), [], NOW, "ko");
    expect(flagged?.line).toBe("Mina Park님에게서 중요한 메일이 왔어요: ‘Lunch?’.");
    expect(flagged?.step).toEqual({
      ask: "열어볼까요?",
      command: "endue.mail.show",
      args: { source: { connector: "acme.imap", instance: "work" }, id: "m-1" },
    });
    expect(mailItem(mail(), ["MINA@example.com"], NOW, "en")?.source).toBe("mail");
    expect(mailItem(mail({ title: "[긴급] 서버 점검" }), [], NOW, "ko")).toBeDefined();
    expect(mailItem(mail({ title: "Need this ASAP" }), [], NOW, "en")).toBeDefined();
  });

  it("a low battery and a full disk are told", () => {
    expect(batteryItem({ battery: false, charge: 5 }, NOW, "en")).toBeUndefined();
    expect(batteryItem({ battery: true, charge: 21 }, NOW, "en")).toBeUndefined();
    expect(batteryItem({ battery: true, charge: 9, charging: true }, NOW, "en")).toBeUndefined();
    const low = batteryItem({ battery: true, charge: 18, minutesLeft: 52 }, NOW, "ko");
    expect(low).toMatchObject({ key: BATTERY, importance: "high" });
    expect(low?.line).toBe("배터리가 18%, 약 52분 남았어요.");
    expect(batteryItem({ battery: true, charge: 10 }, NOW, "en")?.importance).toBe("urgent");

    expect(diskItem({ free: 120 * GB, total: 500 * GB }, NOW, "en")).toBeUndefined();
    const filling = diskItem({ free: 9.5 * GB, total: 150 * GB }, NOW, "en");
    expect(filling).toMatchObject({ key: DISK, importance: "high" });
    expect(filling?.line).toBe("Only 9.5 GB left on the disk.");
    expect(diskItem({ free: 20 * GB, total: 1000 * GB }, NOW, "en")?.importance).toBe("urgent");
    expect(diskItem({ free: 1.5 * GB, total: 16 * GB }, NOW, "en")?.importance).toBe("urgent");
    expect(bytesText(800_000_000)).toBe("800 MB");
    expect(bytesText(21 * GB)).toBe("21 GB");
  });

  it("Usage, Traffic and Fleet notices become items by their level", () => {
    const usage = noticeItem(notice(), NOW, "ko");
    expect(usage).toMatchObject({ source: "usage", importance: "high" });
    expect(usage?.line).toBe("Claude reaches its weekly limit around 18:00.");
    expect(usage?.step).toEqual({ ask: "사용량 열어볼까요?", notice: "n-1" });
    expect(noticeItem(notice({ level: "info" }), NOW, "en")?.importance).toBe("normal");
    expect(noticeItem(notice({ level: "error" }), NOW, "en")?.importance).toBe("urgent");
    const fleet = noticeItem(
      notice({ caller: "desk.fleet", level: "info", title: "Mira waits." }),
      NOW,
      "en",
    );
    expect(fleet).toMatchObject({ source: "fleet", importance: "high", line: "Mira waits." });
    const traffic = noticeItem(notice({ caller: "endue.traffic", level: "info" }), NOW, "en");
    expect(traffic).toMatchObject({ source: "traffic", importance: "normal" });
    // Every other caller is left out.
    expect(noticeItem(notice({ caller: "endue.terminal" }), NOW, "en")).toBeUndefined();
    expect(noticeItem(notice({ caller: "desk" }), NOW, "en")).toBeUndefined();
  });
});
