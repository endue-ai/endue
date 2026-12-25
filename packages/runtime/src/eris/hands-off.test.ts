// "Don't take my mouse" (ADR 1015): a line that only says so, in the desk's six languages and as
// people say it, is told from one that asks for something too; it stops what she does on the
// computer and nothing else, and to a question that borrows the hands it is a no.
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { handsOff, onComputer } from "./hands-off";
import { controlTask } from "./task-control";
import type { ErisTask } from "./tasks";
import type { Component, Row } from "./turn-model";

const SAID = [
  "내 마우스 가져가지 마",
  "내 마우스 가져 가지 말고",
  "아니 내 마우스 좀 가져가지 말라고!",
  "마우스 자꾸 가져가지 마세요.",
  "마우스 가지고 가지 마",
  "마우스 뺏어 가지 마",
  "마우스 쓰지 마",
  "마우스를 움직이지 말아 줘",
  "커서 건드리지 마요",
  "키보드에 손대지 마",
  "내 화면 건드리지 마",
  "에리스, 마우스 만지지 마",
  "마우스 돌려줘",
  "마우스에서 손 떼",
  "마우스 좀 놔 줘",
  "Don't take my mouse",
  "Please don't use my mouse.",
  "Stop moving my cursor!",
  "Stop taking my mouse away",
  "Leave my mouse alone",
  "Hands off my keyboard",
  "Give me my mouse back",
  "Let go of my mouse",
  "マウスを取らないで",
  "マウスを勝手に動かさないでください",
  "マウスを返して",
  "别动我的鼠标",
  "不要抢我的鼠标了",
  "把鼠标还给我",
  "Ne prends pas ma souris",
  "Ne touche pas à ma souris, s'il te plaît",
  "Arrête de bouger ma souris",
  "Laisse ma souris tranquille",
  "Nimm mir nicht die Maus weg",
  "Benutze meine Maus nicht",
  "Lass meine Maus in Ruhe",
  "Finger weg von meiner Maus",
];

const NOT = [
  "",
  "?!",
  "마우스",
  "마우스 쓰지 말고 저장해 줘",
  "내 마우스 가져가지 말고 스크롤만 내려 줘",
  "마우스 설정 열어 줘",
  "마우스 하나 사 줘",
  "마우스 커서 크기 키워 줘",
  "크롬 건드리지 마",
  "그 메일 보내지 마",
  "마우스 가져가",
  "why did you take my mouse?",
  "take my mouse",
  "don't take my meeting notes",
  "don't use the mouse, press save",
  "マウスの設定を開いて",
  "マウスを動かして",
  "打开鼠标设置",
  "用我的鼠标",
  "ouvre les réglages de la souris",
  "Nimm meine Maus",
  "Mausgeschwindigkeit erhöhen",
];

const task = (key: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n: key,
  line: `일 ${key}`,
  spoken: true,
  state: "running",
  startedAt: key,
  calls: 1,
  turnId: `t${key}`,
  ...more,
});
const chrome: Component = { key: "os:Chrome", kind: "app", name: "Chrome", os: "Chrome" };
const row = (of: Component): Row[] => [{ state: "working", calls: 1, ...of }];

function desk(tasks: ErisTask[], stops = true) {
  const store = new Store(emptyState("ko"));
  store.set({ erisTasks: tasks });
  const stop = vi.fn(async (_turn: string) => stops);
  return { ctx: { store, bridge: { brain: { stop } } } as never, stop };
}

describe("a line that says to keep off the mouse (ADR 1015)", () => {
  it("is read in six languages, as people say it", () => {
    for (const line of SAID) expect(handsOff(line), line).toBe(true);
  });

  it("is not one that asks for something, tells her to take it, or names another thing", () => {
    for (const line of NOT) expect(handsOff(line), line).toBe(false);
    expect(handsOff("마우스 가져가지 마 ".repeat(400))).toBe(false);
  });

  it("stops what she does on the computer, and lets her other work and agents go on", async () => {
    const d = desk([
      task(1, { command: "endue.computer.scroll" }),
      task(2, { command: "desk.eris.progress", steps: row(chrome) }),
      task(3, { command: "desk.web.read" }),
      task(4, { command: "desk.agents.send", delegated: true }),
      task(5, { command: "endue.computer.click", state: "done" }),
    ]);
    expect(await controlTask(d.ctx, "내 마우스 가져 가지 말고")).toBe(
      "하던 일을 멈췄어요. 마우스와 키보드는 건드리지 않을게요.",
    );
    expect(d.stop.mock.calls).toEqual([["t1"], ["t2"]]);
  });

  it("is a line for her while she does nothing on the computer", () => {
    const idle = desk([task(1, { command: "desk.web.read" }), task(2, { state: "done" })]);
    expect(controlTask(idle.ctx, "마우스 쓰지 마")).toBeNull();
    expect(idle.stop).not.toHaveBeenCalled();
    expect(controlTask(desk([]).ctx, "마우스 쓰지 마")).toBeNull();
  });

  it("says that it is not sure when the work had ended by then", async () => {
    const d = desk([task(1, { command: "endue.computer.click" })], false);
    expect(await controlTask(d.ctx, "마우스 쓰지 마")).not.toContain("멈췄어요");
  });

  it("knows a task on the computer by its row too, when its app has no name", () => {
    const named: Component = { key: "app:endue.computer", kind: "app", name: "Computer" };
    const own: Component = { key: "app:desk", kind: "app", name: "Desk" };
    const tasks = [task(1, { steps: row(named) }), task(2, { steps: row(own) })];
    expect(onComputer(tasks).map((t) => t.key)).toEqual([1]);
  });
});
