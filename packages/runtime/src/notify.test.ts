import { describe, expect, it } from "vitest";
import { ManualClock } from "./clock";
import { DEFAULT_NOTIFY, type Notice, Notifications, noticeText } from "./notify";
import { policyWords } from "./policies/words";

function center() {
  const clock = new ManualClock();
  const shown: Array<string | null> = [];
  const notifications = new Notifications(clock, (n: Notice | null) =>
    shown.push(n ? noticeText(n) : null),
  );
  return { clock, shown, notifications };
}

describe("Notifications", () => {
  it("shows a notice for as long as its level says, then clears", () => {
    const { clock, shown, notifications } = center();
    notifications.push({
      caller: "example.build",
      title: "Built",
      body: "All green.",
      level: "success",
    });
    expect(shown).toEqual(["Built — All green."]);
    clock.advance(3999);
    expect(notifications.current()?.title).toBe("Built");
    clock.advance(1);
    expect(notifications.current()).toBeNull();
    expect(shown.at(-1)).toBeNull();
  });

  it("keeps an error until it is dismissed", () => {
    const { clock, notifications } = center();
    notifications.push({ caller: "desk", title: "Disk full", level: "error" });
    clock.advance(60_000);
    expect(notifications.current()?.title).toBe("Disk full");
    notifications.dismiss();
    expect(notifications.current()).toBeNull();
  });

  it("shows an error a newer notice covered again once that one ends, until it is dismissed", () => {
    const { clock, notifications } = center();
    notifications.push({ caller: "desk", title: "Shell failed", level: "error" });
    const error = notifications.current();
    expect(error && notifications.stays(error)).toBe(true);
    notifications.push({ caller: "example.build", title: "Built", level: "success" });
    const built = notifications.current();
    expect(built?.title).toBe("Built");
    expect(built && notifications.stays(built)).toBe(false);
    clock.advance(4000);
    expect(notifications.current()?.title).toBe("Shell failed");
    clock.advance(60_000);
    expect(notifications.current()?.title).toBe("Shell failed");
    notifications.dismiss();
    expect(notifications.current()).toBeNull();
  });

  it("holds back what do-not-disturb does not allow, and says how many when it ends", () => {
    const { notifications } = center();
    notifications.configure({ ...DEFAULT_NOTIFY, dnd: true });
    notifications.push({ caller: "example.chat", title: "New message" });
    notifications.push({ caller: "example.chat", title: "Another" });
    expect(notifications.current()).toBeNull();
    notifications.push({ caller: "desk", title: "Disk full", level: "error" });
    expect(notifications.current()?.title).toBe("Disk full");
    notifications.configure({ ...DEFAULT_NOTIFY, dnd: false });
    expect(notifications.current()?.title).toBe("2 notifications while you were away");
    expect(notifications.history().map((n) => [n.title, n.held])).toEqual([
      ["2 notifications while you were away", false],
      ["Disk full", false],
      ["Another", true],
      ["New message", true],
    ]);
  });

  it("says how many it held in the desk's language, one of them too", () => {
    for (const [held, said] of [
      [1, "자리를 비운 동안 알림 1개"],
      [2, "자리를 비운 동안 알림 2개"],
    ] as const) {
      const say = policyWords({ language: () => "ko" });
      const notifications = new Notifications(new ManualClock(), () => {}, { say });
      notifications.configure({ ...DEFAULT_NOTIFY, dnd: true });
      for (let i = 0; i < held; i++) notifications.push({ caller: "example.chat", title: `${i}` });
      notifications.configure({ ...DEFAULT_NOTIFY, dnd: false });
      expect(notifications.current()?.title).toBe(said);
    }
  });

  it("keeps only as much history as the setting says, newest first", () => {
    const { notifications } = center();
    notifications.configure({ ...DEFAULT_NOTIFY, history: 2 });
    for (const title of ["one", "two", "three"]) notifications.push({ caller: "desk", title });
    expect(notifications.history().map((n) => n.title)).toEqual(["three", "two"]);
    notifications.clear();
    expect(notifications.history()).toEqual([]);
  });

  it("keeps a notice's actions, in the history too", () => {
    const { notifications } = center();
    const actions = [
      {
        label: "Show in file manager",
        command: "desk.files.reveal",
        args: { path: "/data/store.json.broken" },
      },
    ];
    notifications.push({ caller: "desk", title: "store.json could not be read", actions });
    expect(notifications.current()?.actions).toEqual(actions);
    expect(notifications.history()[0]?.actions).toEqual(actions);
  });

  it("shows a notice with actions again once the newer one ends, until it is dismissed", () => {
    const { clock, notifications } = center();
    const action = { label: "Turn on again", command: "desk.apps.turn-on-again" };
    notifications.push({
      caller: "desk",
      title: "Quarantined",
      level: "warning",
      actions: [action],
    });
    notifications.push({ caller: "example.build", title: "Built", level: "success" });
    expect(notifications.current()?.title).toBe("Built");
    clock.advance(4000);
    expect(notifications.current()?.title).toBe("Quarantined");
    clock.advance(60_000);
    expect(notifications.current()?.title, "a notice with actions waits").toBe("Quarantined");
    notifications.dismiss();
    expect(notifications.current()).toBeNull();
  });
});

describe("a passing notice", () => {
  it("shows with its actions for its own time, then goes, and is kept nowhere", () => {
    const { clock, shown, notifications } = center();
    const heard: string[] = [];
    notifications.onPush((notice) => heard.push(notice.title));
    const notice = notifications.push({
      caller: "desk",
      title: "Put “Mail” beside “Plan”",
      actions: [{ label: "Undo", command: "desk.windows.restore-arrangement" }],
      passes: 6000,
    });
    expect(shown).toEqual(["Put “Mail” beside “Plan”"]);
    expect(notifications.stays(notice)).toBe(false);
    expect(notifications.history()).toEqual([]);
    expect(notifications.unread()).toBe(0);
    expect(heard).toEqual([]);
    clock.advance(5999);
    expect(notifications.current()).toBe(notice);
    clock.advance(1);
    expect(notifications.current()).toBeNull();
  });

  it("gives way to a notice that stays, which shows again after it", () => {
    const { clock, notifications } = center();
    notifications.push({ caller: "desk", title: "Shell failed", level: "error" });
    notifications.push({ caller: "desk", title: "Moved", passes: 2000 });
    expect(notifications.current()?.title).toBe("Moved");
    clock.advance(2000);
    expect(notifications.current()?.title).toBe("Shell failed");
  });

  it("is not shown during do-not-disturb", () => {
    const { shown, notifications } = center();
    notifications.configure({ ...DEFAULT_NOTIFY, dnd: true });
    notifications.push({ caller: "desk", title: "Moved", passes: 2000 });
    expect(shown).toEqual([]);
    expect(notifications.history()).toEqual([]);
  });
});
