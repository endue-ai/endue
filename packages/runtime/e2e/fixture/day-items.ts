// The Today card's sample day (ADR 0813), for the shell page's ?day=1: today's events, what is due
// and the unread mail, at hours of the page's own today, since the card reads the real clock.
// Made-up names. Never shipped.
import type { Item } from "@endue-ai/bridge";

const source = (connector: string) => ({ connector, instance: "default" });

export function dayItems(now = Date.now()): Item[] {
  const d = new Date(now);
  const at = (hour: number, minute = 0, days = 0) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour, minute).toISOString();
  const calendar = source("desk.calendar");
  const reminders = source("desk.reminders");
  const mail = source("desk.mail");
  const updatedAt = at(0);
  return [
    {
      kind: "event",
      id: "standup",
      source: calendar,
      title: "팀 스탠드업",
      updatedAt,
      start: at(9, 30),
      end: at(9, 45),
      location: "회의실 B",
    },
    {
      kind: "event",
      id: "review",
      source: calendar,
      title: "디자인 리뷰",
      updatedAt,
      start: at(11),
      end: at(12),
      location: "온라인",
    },
    {
      kind: "event",
      id: "investors",
      source: calendar,
      title: "투자자 미팅 준비",
      updatedAt,
      start: at(14),
      end: at(15),
    },
    {
      kind: "event",
      id: "tomorrow",
      source: calendar,
      title: "주간 회고",
      updatedAt,
      start: at(10, 0, 1),
      end: at(11, 0, 1),
    },
    {
      kind: "task",
      id: "quote",
      source: reminders,
      title: "견적서 보내기",
      updatedAt,
      status: "open",
      due: at(18),
    },
    {
      kind: "task",
      id: "dentist",
      source: reminders,
      title: "치과 예약 확인",
      updatedAt,
      status: "open",
      due: at(0),
      project: "개인",
    },
    {
      kind: "message",
      id: "contract",
      source: mail,
      title: "계약서 수정본 확인 요청",
      updatedAt,
      from: { name: "김지은" },
      receivedAt: at(22, 14, -1),
      unread: true,
    },
    {
      kind: "message",
      id: "lunch",
      source: mail,
      title: "금요일 점심 장소",
      updatedAt,
      from: { name: "박서준" },
      receivedAt: at(8, 5),
      unread: true,
    },
    {
      kind: "message",
      id: "invoice",
      source: mail,
      title: "12월 청구서",
      updatedAt,
      from: { name: "회계팀" },
      receivedAt: at(7, 40),
      unread: false,
    },
  ] as Item[];
}
