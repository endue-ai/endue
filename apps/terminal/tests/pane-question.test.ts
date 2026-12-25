// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createNotes } from "../ui/notes.js";
import { type Mounted, mount } from "./harness";

// A program that still runs as its terminal closes or starts again is asked about over the
// terminal's own pane, where the person works, and no longer in the desk's talk line: that one is
// for what the person and Eris say. The answer in front keeps the program.

const sayIn = (language: "en" | "ko") => (id: string, vars?: Record<string, string | number>) =>
  `${language}:${id}${vars ? `:${JSON.stringify(vars)}` : ""}`;

function pane() {
  const focused: string[] = [];
  const item = {
    pane: document.createElement("div"),
    note: null as HTMLElement | null,
    term: { focus: () => focused.push("term") },
  };
  document.body.append(item.pane);
  return { item, focused };
}
const words = (): [string, string, string] => ["npm is running.", "Keep it running", "End"];
const buttons = (root: HTMLElement) => [...root.querySelectorAll("button")];

describe("the question over a pane", () => {
  it("has Keep in front, filled and holding the keys, and End after it", () => {
    const { item } = pane();
    const notes = createNotes(document, sayIn("en"));
    void notes.confirmEnd(item, words);
    const [keep, end] = buttons(item.pane);
    expect(item.pane.querySelector(".pane-note span")?.textContent).toBe("npm is running.");
    expect([keep?.textContent, end?.textContent]).toEqual(["Keep it running", "End"]);
    expect(keep?.classList.contains("desk-btn-primary")).toBe(true);
    expect(end?.classList.contains("desk-btn-primary")).toBe(false);
    expect(document.activeElement).toBe(keep);
  });

  it("ends only on End: Keep, Escape and a question nobody answered keep the program", async () => {
    const notes = createNotes(document, sayIn("en"));
    const asked = () => {
      const { item, focused } = pane();
      return { item, focused, answer: notes.confirmEnd(item, words) };
    };
    const kept = asked();
    buttons(kept.item.pane)[0]?.click();
    await expect(kept.answer).resolves.toBe(false);
    expect(kept.item.pane.querySelector(".pane-note")).toBeNull();
    expect(kept.focused).toEqual(["term"]);

    const ended = asked();
    buttons(ended.item.pane)[1]?.click();
    await expect(ended.answer).resolves.toBe(true);
    expect(ended.item.note).toBeNull();

    const escaped = asked();
    escaped.item.note?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await expect(escaped.answer).resolves.toBe(false);

    // The program ended by itself meanwhile: its banner takes the question's place.
    const covered = asked();
    notes.note(covered.item, "The program ended.", [["Restart", true, () => {}]]);
    await expect(covered.answer).resolves.toBe(false);
    expect(covered.item.pane.querySelectorAll(".pane-note")).toHaveLength(1);
    expect(covered.item.note?.textContent).toContain("The program ended.");
    // Nobody pressed anything: the keys stay where they are.
    expect(covered.focused).toEqual([]);

    // The pane went (its terminal closed another way).
    const gone = asked();
    notes.unnote(gone.item);
    await expect(gone.answer).resolves.toBe(false);
    expect(gone.item.pane.querySelector(".pane-note")).toBeNull();
  });

  it("is answered once, however often its buttons are pressed", async () => {
    const { item, focused } = pane();
    const notes = createNotes(document, sayIn("en"));
    const answer = notes.confirmEnd(item, words);
    const [keep, end] = buttons(item.pane);
    end?.click();
    keep?.click();
    end?.click();
    await expect(answer).resolves.toBe(true);
    expect(focused).toEqual(["term"]);
  });

  it("a second question on the same pane answers the first with Keep", async () => {
    const { item } = pane();
    const notes = createNotes(document, sayIn("en"));
    const first = notes.confirmEnd(item, words);
    const second = notes.confirmEnd(item, () => ["vim is running.", "Keep it running", "End"]);
    await expect(first).resolves.toBe(false);
    expect(item.pane.querySelectorAll(".pane-note")).toHaveLength(1);
    expect(item.pane.querySelector(".pane-note span")?.textContent).toBe("vim is running.");
    buttons(item.pane)[1]?.click();
    await expect(second).resolves.toBe(true);
  });

  it("is said again when the language changes, and a paste's question with it", () => {
    let t = sayIn("en");
    const notes = createNotes(document, (id, vars) => t(id, vars));
    const running = pane();
    const pasting = pane();
    void notes.confirmEnd(running.item, () => [t("protect.close.title"), t("protect.keep"), "x"]);
    void notes.ask(pasting.item, 3);
    t = sayIn("ko");
    notes.speak();
    expect(running.item.pane.querySelector("span")?.textContent).toBe("ko:protect.close.title");
    expect(buttons(running.item.pane)[0]?.textContent).toBe("ko:protect.keep");
    expect(pasting.item.pane.querySelector("span")?.textContent).toBe('ko:paste.ask:{"count":3}');
    expect(buttons(pasting.item.pane).map((b) => b.textContent)).toEqual([
      "ko:paste.confirm",
      "ko:paste.cancel",
    ]);
  });

  it("a paste's question that a banner covers is answered with no paste", async () => {
    const { item } = pane();
    const notes = createNotes(document, sayIn("en"));
    const paste = notes.ask(item, 40);
    notes.note(item, "The program ended.", []);
    await expect(paste).resolves.toBe(false);
  });

  it("keeps an overlong and a Korean question on the pane as written", () => {
    const { item } = pane();
    const notes = createNotes(document, sayIn("en"));
    const long = `${"한글 프로그램 ".repeat(60)}실행 중입니다`;
    void notes.confirmEnd(item, () => [long, "계속 실행", "종료하고 닫기"]);
    expect(item.pane.querySelector(".pane-note span")?.textContent).toBe(long);
    expect(buttons(item.pane).map((b) => b.textContent)).toEqual(["계속 실행", "종료하고 닫기"]);
  });
});

const row = (pid: number, parentPid: number, name: string) => ({ pid, parentPid, name });
const SHELL = 1001;

/** A terminal whose shell runs `program`, on a view that can ask over a pane. */
async function running(program = "npm", commands: Record<string, (args: unknown) => unknown> = {}) {
  const asked: Array<{ id: string; words: [string, string, string] }> = [];
  const state = { end: false };
  const m = await mount({
    later: () => () => {},
    commands: {
      "desk.processes": () => ({ processes: [row(SHELL, 1, "zsh"), row(2000, SHELL, program)] }),
      ...commands,
    },
  });
  m.view.confirmEnd = async (id, words) => {
    asked.push({ id, words: words() });
    return state.end;
  };
  m.app.input("t-1", `${program}\r`);
  await m.settle();
  return { ...m, asked, state };
}

let next = 0;
/** Invoke a command of the terminal's as an agent would through the core. */
async function asAgent({ host, settle }: Mounted, id: string, args: Record<string, unknown>) {
  next += 1;
  host.emit({
    event: "cmd.invoked",
    data: { id, invocationId: `q-${next}`, caller: "agent:eris", args },
  });
  await settle();
}

describe("a close or a restart with a program running", () => {
  it("the person is asked over the pane, shown first, and the talk line is asked nothing", async () => {
    const t = await running();
    await t.app.close("t-1");
    await t.settle();
    expect(t.asked).toEqual([
      {
        id: "t-1",
        words: [
          "npm is running in zsh. End it and close?",
          "Keep it running",
          "End the program and close",
        ],
      },
    ]);
    expect(t.ran("desk.palette.pick")).toEqual([]);
    expect(t.view.shown.at(-1)).toBe("t-1");
    expect(t.view.focused.at(-1)).toBe("t-1");
    // Keep: it stays, and nothing was ended.
    expect(t.app.sessions()).toHaveLength(1);
    expect(t.params("proc.kill")).toEqual([]);
    // End: it goes.
    t.state.end = true;
    await t.app.close("t-1");
    await t.settle();
    expect(t.asked).toHaveLength(2);
    expect(t.app.sessions()).toEqual([]);
  });

  it("a restart is asked about the same way", async () => {
    const t = await running("vim");
    await t.app.restart("t-1");
    await t.settle();
    expect(t.asked.map((a) => a.words[0])).toEqual(["vim is running in zsh. End it and restart?"]);
    expect(t.ran("desk.palette.pick")).toEqual([]);
    expect(t.params("proc.kill")).toEqual([]);
  });

  it("the question is over the tab it is about, one that was out of sight too", async () => {
    const t = await running();
    await t.host.command("endue.terminal.new");
    await t.settle();
    const [, second] = t.app.sessions();
    expect(t.view.shown.at(-1)).toBe(second?.id);
    await t.app.close("t-1");
    await t.settle();
    expect(t.asked.map((a) => a.id)).toEqual(["t-1"]);
    expect(t.view.shown.at(-1)).toBe("t-1");
  });

  it("an agent's call is asked about in the talk line, where its work is said", async () => {
    const picked: unknown[] = [];
    const t = await running("npm", {
      "desk.palette.pick": (args) => {
        picked.push(args);
        return "cancel";
      },
    });
    await asAgent(t, "endue.terminal.close", { force: true });
    expect(picked).toHaveLength(1);
    expect(t.asked).toEqual([]);
    expect(t.app.sessions()).toHaveLength(1);
    // Without force an agent is refused, and nobody is asked.
    await asAgent(t, "endue.terminal.close", {});
    expect(picked).toHaveLength(1);
    expect(t.asked).toEqual([]);
  });

  it("a view that cannot ask leaves the question to the talk line, as before", async () => {
    const picked: unknown[] = [];
    const m = await mount({
      later: () => () => {},
      commands: {
        "desk.processes": () => ({ processes: [row(SHELL, 1, "zsh"), row(2000, SHELL, "top")] }),
        "desk.palette.pick": (args) => {
          picked.push(args);
          return "cancel";
        },
      },
    });
    m.app.input("t-1", "top\r");
    await m.settle();
    await m.app.close("t-1");
    await m.settle();
    expect(picked).toHaveLength(1);
    expect(m.app.sessions()).toHaveLength(1);
  });

  it("nothing is asked, anywhere, once the program is over", async () => {
    let rows = [row(SHELL, 1, "zsh"), row(2000, SHELL, "ls")];
    const t = await running("ls", { "desk.processes": () => ({ processes: rows }) });
    rows = [row(SHELL, 1, "zsh")];
    await t.app.close("t-1");
    await t.settle();
    expect(t.asked).toEqual([]);
    expect(t.ran("desk.palette.pick")).toEqual([]);
    expect(t.app.sessions()).toEqual([]);
  });
});

describe("what the desk is told of a session's work", () => {
  const told = (m: Mounted) =>
    m.ran("desk.buffers.update") as Array<{ id: string; modified: boolean; work?: string }>;

  it("is the program's name once it was found, and no name before", async () => {
    let rows = [row(SHELL, 1, "zsh"), row(2000, SHELL, "npm"), row(2001, 2000, "node")];
    const timers: Array<() => void> = [];
    const m = await mount({
      later: (_ms, run) => {
        timers.push(run);
        return () => {};
      },
      commands: { "desk.processes": () => ({ processes: rows }) },
    });
    m.app.input("t-1", "npm run dev\r");
    await m.settle();
    // A guess from the Enter: it works, and nobody knows at what yet.
    expect(told(m).at(-1)).toEqual({ id: "endue.terminal:1", modified: true });
    timers.shift()?.();
    await m.settle();
    expect(told(m).at(-1)).toEqual({ id: "endue.terminal:1", modified: true, work: "npm" });
    // The same again says nothing again.
    const before = told(m).length;
    timers.shift()?.();
    await m.settle();
    expect(told(m)).toHaveLength(before);
    // It ended: the session works no more, and the name is taken back.
    rows = [row(SHELL, 1, "zsh")];
    timers.shift()?.();
    await m.settle();
    expect(told(m).at(-1)).toEqual({ id: "endue.terminal:1", modified: false, work: "" });
  });

  it("is the program a tab of its own runs", async () => {
    const m = await mount({ later: () => () => {} });
    await m.host.command("endue.terminal.run", { command: "/usr/local/bin/htop" });
    await m.settle();
    expect(told(m).at(-1)).toMatchObject({ modified: true, work: "htop" });
  });

  it("a shell that marks its prompt works without a name", async () => {
    const m = await mount({ later: () => () => {} });
    m.app.osc("t-1", 133, "A");
    m.app.input("t-1", "sleep 100\r");
    m.app.osc("t-1", 133, "C");
    await m.settle();
    expect(told(m).at(-1)).toEqual({ id: "endue.terminal:1", modified: true });
  });
});
