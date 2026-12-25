// @vitest-environment jsdom
// The Today card on its page (ui/index.html, ui/view.js, ui/card.js) over the test host (ADR 0813):
// the date and where the day came from, a row per event, task and message with the rest counted,
// a part not connected offering its connection, the full view one press away, the morning switch,
// and a change of the index drawn again.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { EventItem, Item, MessageItem, TaskItem } from "../../../packages/bridge/src/index";
import { createDay } from "../ui/card.js";
import { createView } from "../ui/view.js";
import { hostWith } from "./host";
import { say } from "./say";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const at = (hour: number, minute = 0, day = 18) => new Date(2026, 11, day, hour, minute).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const NOW = at(8, 30);
const source = (connector: string) => ({ connector, instance: "default" });

const event = (title: string, start: number, end: number, location?: string) =>
  ({
    kind: "event",
    id: title,
    source: source("desk.calendar"),
    title,
    updatedAt: iso(at(0)),
    start: iso(start),
    end: iso(end),
    ...(location ? { location } : {}),
  }) as EventItem;
const task = (title: string, due: number) =>
  ({
    kind: "task",
    id: title,
    source: source("desk.reminders"),
    title,
    updatedAt: iso(at(0)),
    status: "open",
    due: iso(due),
  }) as TaskItem;
const message = (title: string, received: number) =>
  ({
    kind: "message",
    id: title,
    source: source("desk.mail"),
    title,
    updatedAt: iso(received),
    from: { name: "Mina" },
    receivedAt: iso(received),
    unread: true,
  }) as MessageItem;

afterEach(() => {
  document.body.replaceChildren();
});

async function open(items: Item[], options: Parameters<typeof hostWith>[2] = {}, read = {}) {
  document.documentElement.innerHTML = page.replace(/<script[\s\S]*?<\/script>/g, "");
  const got = await hostWith(items, read, options);
  const { ctx } = got;
  let card: ReturnType<typeof createDay> | undefined;
  const view = createView(
    document,
    {
      connect: (kind) => card?.connect(kind),
      all: () => card?.all(),
      morning: (on) => card?.morning(on),
      again: () => card?.again(),
    },
    ctx.messages.t,
    () => "en",
  );
  view.label();
  view.wire();
  card = createDay(ctx as never, view, { now: () => NOW });
  await card.start();
  await got.host.settle();
  const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`);
  const rows = (name: string) =>
    [...(part(name)?.querySelectorAll(".day-row") ?? [])].map((row) =>
      [...row.querySelectorAll(".desk-list-meta, .desk-list-title, .desk-list-desc, button")]
        .map((cell) => cell.textContent ?? "")
        .filter(Boolean)
        .join(" "),
    );
  const text = (id: string) => document.getElementById(id)?.textContent ?? "";
  return { ...got, card, part, rows, text };
}

it("shows the date, its sources, and a row per event, task and message", async () => {
  const { rows, text, part } = await open([
    event("Stand-up", at(9, 30), at(9, 45), "Room B"),
    event("Design review", at(11), at(12), "Online"),
    task("Send the quote", at(18)),
    message("Contract changes", at(22, 14, 17)),
  ]);
  expect(text("date")).toBe(
    new Intl.DateTimeFormat("en", { month: "long", day: "numeric", weekday: "long" }).format(NOW),
  );
  expect(text("sources")).toBe(
    say("source.line", { sources: "Mac Calendar · Reminders · your messages" }),
  );
  expect(rows("events")).toEqual([
    "09:30–09:45 Stand-up Room B",
    "11:00–12:00 Design review Online",
  ]);
  expect(part("events")?.querySelector("[data-count]")?.textContent).toBe("2");
  const check = part("events")?.querySelector<HTMLElement>("[data-check]");
  expect(check?.hidden).toBe(false);
  expect(check?.textContent).toBe(say("events.clear"));
  expect(rows("tasks")).toEqual([`Send the quote ${say("tasks.by", { time: "18:00" })}`]);
  expect(rows("messages")).toEqual([
    `Contract changes Mina ${say("messages.yesterday", { time: "22:14" })}`,
  ]);
  expect(text("morning")).toBe(say("morning.on"));
});

it("says how many events overlap, and counts the rows past four", async () => {
  const events = [9, 10, 11, 12, 13].map((hour) => event(`At ${hour}`, at(hour), at(hour, 30)));
  const { rows, part } = await open([...events, event("Clash", at(9, 15), at(9, 45))]);
  expect(rows("events")).toHaveLength(5);
  expect(rows("events").at(-1)).toBe(say("more", { count: 2 }));
  expect(part("events")?.querySelector("[data-count]")?.textContent).toBe("6");
  expect(part("events")?.querySelector("[data-check]")?.textContent).toBe(
    say("events.clash", { count: 2 }),
  );
});

it("a part not connected offers its connection; one with nothing today says so", async () => {
  const { rows, part, text, ran } = await open([event("Tomorrow", at(9, 0, 19), at(10, 0, 19))]);
  expect(text("sources")).toBe(say("source.none"));
  expect(rows("events")).toEqual([say("events.none")]);
  expect(part("events")?.dataset.state).toBe("connected");
  expect(part("tasks")?.dataset.state).toBe("unconnected");
  expect(rows("tasks")).toEqual([`${say("tasks.connect")} ${say("connect")}`]);
  part("messages")?.querySelector<HTMLButtonElement>("[data-connect]")?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(ran).toContainEqual({ id: "desk.connectors.open", args: { kinds: ["message"] } });
});

it("opens the full Today view, and switches the morning opening off and on", async () => {
  const { ran, text, host } = await open([], { morning: true });
  document.getElementById("all")?.click();
  const button = document.getElementById("morning-switch") as HTMLButtonElement;
  expect(button.hidden).toBe(false);
  expect(button.textContent).toBe(say("morning.stop"));
  button.click();
  await host.settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(ran).toContainEqual({ id: "desk.today.open", args: {} });
  expect(ran).toContainEqual({ id: "desk.day.morning", args: { on: false } });
  expect(text("morning")).toBe(say("morning.off"));
  expect(button.textContent).toBe(say("morning.start"));
});

it("draws again when the index changes", async () => {
  const { rows, host, card } = await open([task("Send the quote", at(18))]);
  host.upsert(task("Call the dentist", at(10)));
  await new Promise((resolve) => setTimeout(resolve, 350));
  await card.settled();
  expect(rows("tasks")).toEqual([
    `Call the dentist ${say("tasks.by", { time: "10:00" })}`,
    `Send the quote ${say("tasks.by", { time: "18:00" })}`,
  ]);
});

it("a part that could not be read says why in its place, and reads again; it offers no connection", async () => {
  const { part, host, text } = await open([], {}, { kinds: ["task"] });
  expect(text("sources")).toBe("");
  host.upsert(task("Send the quote", at(18)));
  const failed = part("events");
  expect(failed?.dataset.state).toBe("failed");
  expect(failed?.querySelector("[data-connect]")).toBeNull();
  const panel = failed?.querySelector(".desk-error-panel");
  expect(panel?.textContent).toContain(say("events.failed"));
  expect(panel?.textContent).toContain("Permission to do this has not been given.");
  panel?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  await host.settle();
  expect(part("tasks")?.querySelectorAll(".desk-list-title")).toHaveLength(1);
  expect(part("events")?.querySelectorAll(".desk-error-panel")).toHaveLength(1);
});

it("says under the card what did not open, and keeps the morning's switch when it was not changed", async () => {
  const { host, text, card } = await open([], { fails: ["desk.today.open", "desk.day.morning"] });
  document.getElementById("all")?.click();
  await host.settle();
  expect(text("status")).toContain(say("open.failed"));
  expect(text("status")).toContain("the desk is asleep");
  await card.morning(false);
  expect(text("status")).toContain(say("morning.failed"));
  expect(text("morning")).toBe(say("morning.on"));
});
