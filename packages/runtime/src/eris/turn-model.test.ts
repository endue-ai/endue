// One turn of Eris's as her card shows it (FT-06, ADR 0409): a row per component in the order she
// first went to it, calls folded into their row, and how each row and the turn ended.
import { describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import { componentOf, FOLDER_ROW, TurnModel } from "./turn-model";

const call = (callId: string, command: string, provider: string, title?: string) => ({
  out: { kind: "tool", callId, command, provider, ...(title ? { title } : {}) } as BrainStep,
  back: (ok = true, message?: string) =>
    ({
      kind: "tool-result",
      callId,
      command,
      provider,
      ok,
      ...(message ? { message } : {}),
    }) as BrainStep,
});

describe("the turn's rows", () => {
  it("calls_to_one_component_fold_into_its_row", () => {
    const turn = new TurnModel("Tidy my mail", 0);
    const a = call("c1", "endue.mail.latest", "endue.mail", "Latest mail");
    const b = call("c2", "endue.files.list", "endue.files", "List files");
    const c = call("c3", "endue.mail.archive", "endue.mail", "Archive mail");
    turn.step(a.out, 0);
    turn.step(b.out, 10);
    turn.step(a.back(), 200);
    turn.step(c.out, 300);
    const rows = turn.rows();
    expect(rows.map((r) => [r.name, r.calls, r.state])).toEqual([
      ["Mail", 2, "working"],
      ["Files", 1, "working"],
    ]);
    expect(rows[0]?.title).toBe("Archive mail");
    turn.step(c.back(), 900);
    turn.step(b.back(), 950);
    expect(turn.rows().map((r) => [r.state, r.took])).toEqual([
      ["done", 900],
      ["done", 940],
    ]);
    expect(turn.counts()).toEqual({ over: 2, total: 2, failed: 0, steps: 3 });
  });

  it("a_row_keeps_where_its_latest_answer_lies_and_its_line", () => {
    // ADR 0760: the answer's focus and gist; a failed call keeps its place but gives no line.
    const turn = new TurnModel("What did November bring?", 0);
    const read = call("c1", "endue.sheets.read", "endue.sheets", "Read a range");
    const sum = call("c2", "endue.sheets.sum", "endue.sheets", "Add a range");
    const region = { x: 12.5, y: 146.5, width: 324.5, height: 27.5, kind: "read" as const };
    turn.step(read.out, 0);
    turn.step({ ...read.back(), focus: { regions: [region] }, gist: "420M · +18%" }, 10);
    expect(turn.rows()[0]).toMatchObject({ focus: { regions: [region] }, gist: "420M · +18%" });
    const below = { ...region, y: 174.5 };
    turn.step(sum.out, 20);
    turn.step({ ...sum.back(false, "No numbers"), focus: { regions: [below] }, gist: "0" }, 30);
    expect(turn.rows()[0]).toMatchObject({ focus: { regions: [below] }, gist: "420M · +18%" });
  });

  it("a_failed_row_names_the_command_that_failed_not_its_latest", () => {
    const turn = new TurnModel("Ask the agents again", 0);
    const hand = call("c1", "desk.eris.delegate", "desk", "Hand work over");
    const look = call("c2", "desk.eris.helpers", "desk", "Show Eris's agents");
    turn.step(hand.out, 0);
    turn.step(hand.back(false, "Task batch-4-1 is still on this work."), 10);
    turn.step(look.out, 20);
    turn.step(look.back(), 30);
    const [row] = turn.rows();
    expect([row?.state, row?.title, row?.message]).toEqual([
      "failed",
      "Hand work over",
      "Task batch-4-1 is still on this work.",
    ]);
  });

  it("a_command_run_again_that_went_through_no_longer_fails_its_row", () => {
    // She asked for Chrome's tabs, macOS had not asked the person yet; she said why and asked again.
    const turn = new TurnModel("Chrome에다가 NAVER 열어 봐", 0);
    const first = call("c1", "desk.browser.tabs", "desk.browser", "브라우저: 열린 탭 목록");
    const again = call("c2", "desk.browser.tabs", "desk.browser", "브라우저: 열린 탭 목록");
    turn.step(first.out, 0);
    turn.step(
      first.back(false, "macOS has not yet asked the person whether endue may use Google Chrome."),
      10,
    );
    expect(turn.rows()[0]?.state).toBe("failed");
    turn.step(again.out, 20);
    // While it runs again, the row works; the failure before it is not shown.
    expect(turn.rows()[0]).toMatchObject({ state: "working", calls: 2 });
    turn.step(again.back(), 30);
    expect(turn.rows()[0]).toMatchObject({ state: "done", calls: 2 });
    expect(turn.rows()[0]?.message).toBeUndefined();
    expect(turn.counts().failed).toBe(0);
    // Run a third time and failing, it fails the row again.
    const third = call("c3", "desk.browser.tabs", "desk.browser", "브라우저: 열린 탭 목록");
    turn.step(third.out, 40);
    turn.step(third.back(false, "Google Chrome is not open"), 50);
    expect(turn.rows()[0]).toMatchObject({ state: "failed", message: "Google Chrome is not open" });
  });

  it("a_desk_command_that_names_a_window_is_that_windows_row", () => {
    const turn = new TurnModel("Put the notes beside the calendar", 0);
    const files = call("c0", "endue.files.list", "endue.files");
    const place = call("c1", "desk.windows.place", "desk", "Place a window");
    turn.step(files.out, 0);
    turn.step(place.out, 5);
    expect(turn.rows().map((r) => r.key)).toEqual(["app:endue.files", "app:desk"]);
    // The desk runs it and its arguments name the window: the row is that window's, in its place.
    turn.hint("desk.windows.place", { window: { id: "w-notes", title: "Notes" } });
    const rows = turn.rows();
    expect(rows.map((r) => [r.key, r.kind, r.name, r.window])).toEqual([
      ["app:endue.files", "app", "Files", undefined],
      ["window:w-notes", "window", "Notes", "w-notes"],
    ]);
    // An app's call that names its window keeps the app's row and shows the window's title.
    turn.hint("endue.files.list", { window: { id: "w-files", title: "Downloads" } });
    expect(turn.rows()[0]).toMatchObject({ key: "app:endue.files", place: "Downloads" });
  });

  it("an_endue_ask_is_the_agents_row", () => {
    const turn = new TurnModel("Ask Mina's agent about lunch", 0);
    const ask = call("c1", "desk.endue.ask", "desk", "Ask an endue agent");
    turn.step(ask.out, 0);
    turn.hint("desk.endue.ask", { agent: { id: "agent-mina", name: "Mina" } });
    expect(turn.rows()).toMatchObject([
      { key: "endue:agent-mina", kind: "endue", name: "Mina", agent: "agent-mina" },
    ]);
    const local = componentOf(
      { command: "desk.agents.ask", provider: "desk" },
      { agent: { id: "codex", name: "Codex" } },
    );
    expect(local).toMatchObject({ key: "agent:codex", kind: "agent", name: "Codex" });
  });

  it("a_failed_step_says_the_commands_message", () => {
    const turn = new TurnModel("Read the report", 0);
    const read = call("c1", "endue.files.read", "endue.files", "Read a file");
    turn.step(read.out, 0);
    turn.step(read.back(false, "no such file: report.md"), 50);
    expect(turn.rows()[0]).toMatchObject({
      state: "failed",
      message: "no such file: report.md",
    });
    expect(turn.counts().failed).toBe(1);
  });

  it("a_hint_that_the_call_failed_fails_its_row", () => {
    // Two asks side by side: each answer finds the call on the row of the agent it names.
    const turn = new TurnModel("Say hello to both", 0);
    const mina = call("c1", "desk.endue.ask", "desk", "Ask an endue agent");
    const theo = call("c2", "desk.endue.ask", "desk", "Ask an endue agent");
    const name = (id: string) => ({ agent: { id, name: id.toUpperCase() } });
    turn.step(mina.out, 0);
    turn.hint("desk.endue.ask", name("mina"));
    turn.step(theo.out, 5);
    turn.hint("desk.endue.ask", name("theo"));
    // Mina's answer comes before her tool result, which is ok: the row still fails, with why.
    turn.hint("desk.endue.ask", { ...name("mina"), failed: "This week's usage is used up." });
    turn.step(mina.back(), 40);
    // Theo's result is in first; his answer then fails the row, here without a reason.
    turn.step(theo.back(), 50);
    expect(turn.rows().map((r) => r.state)).toEqual(["failed", "done"]);
    turn.hint("desk.endue.ask", { ...name("theo"), failed: "" });
    const rows = turn.rows();
    expect(rows.map((r) => [r.key, r.state, r.message])).toEqual([
      ["endue:mina", "failed", "This week's usage is used up."],
      ["endue:theo", "failed", undefined],
    ]);
    expect(turn.counts().failed).toBe(2);
  });
});

describe("a row where she made something (ADR 0802)", () => {
  it("is marked by a call that may make or change something there, and by no call that only looks", () => {
    const m = new TurnModel("Compare the prices in a sheet", 0);
    const look = call("c1", "example.browser.go", "example.browser");
    const write = call("c2", "example.sheets.write", "example.sheets");
    m.step(look.out, 10);
    m.step(look.back(), 20);
    m.step(write.out, 30, undefined, true);
    m.step(write.back(), 40);
    const [browser, sheets] = m.rows();
    expect(browser).not.toHaveProperty("made");
    expect(sheets).toMatchObject({ key: "app:example.sheets", made: true });
  });
});

describe("how a turn ends", () => {
  it("windows the line names wait in rows before the first call", () => {
    const about = [
      { key: "window:w1", kind: "window" as const, name: "Mail", window: "w1" },
      { key: "window:w2", kind: "window" as const, name: "Notes", window: "w2" },
    ];
    const turn = new TurnModel("Go through these", 0, about);
    expect(turn.rows().map((r) => r.state)).toEqual(["waiting", "waiting"]);
  });

  it("stop leaves every row done, failed, stopped or sent", () => {
    const turn = new TurnModel("Do several things", 0, [
      { key: "window:w9", kind: "window", name: "Later", window: "w9" },
    ]);
    const mail = call("c1", "endue.mail.send", "endue.mail", "Send mail");
    const agent = call("c2", "desk.agents.ask", "desk", "Hand an agent work");
    const files = call("c3", "endue.files.list", "endue.files");
    turn.step(mail.out, 0);
    turn.step(agent.out, 0);
    turn.hint("desk.agents.ask", { agent: { id: "codex", name: "Codex" } });
    turn.step(files.out, 0);
    turn.step(files.back(), 10);
    turn.end({ text: "Stopped.", reason: "stopped" }, 20);
    expect(turn.rows().map((r) => [r.name, r.state])).toEqual([
      ["Later", "stopped"],
      ["Mail", "sent"],
      ["Codex", "stopped"],
      ["Files", "done"],
    ]);
    expect(turn.outcome).toBe("stopped");
  });

  it("a row waits for the person while its approval is open", () => {
    const turn = new TurnModel("Save it", 0);
    const save = call("c1", "endue.files.write", "endue.files", "Save a file");
    turn.step(save.out, 0);
    const before = turn.key();
    turn.needs("a-1", true);
    expect(turn.rows()[0]?.state).toBe("needs");
    expect(turn.key()).not.toBe(before);
    turn.needs("a-1", false);
    expect(turn.rows()[0]?.state).toBe("working");
    // Her answer filling does not change what is announced.
    const key = turn.key();
    turn.delta("Saving");
    expect(turn.key()).toBe(key);
  });

  it("calls_that_run_together_take_the_hints_of_their_own_runs", () => {
    // Three windows close at once (ADR 0776): the second's answer comes back last and names its
    // window only then, yet it goes to its own call, not to the newest.
    const turn = new TurnModel("Close these", 0);
    const closes = ["c1", "c2", "c3"].map((id) =>
      call(id, "desk.windows.close", "desk", "Close a window"),
    );
    const window = (id: string) => ({ window: { id, title: id.toUpperCase() } });
    const started: Array<string | undefined> = [];
    for (const [n, close] of closes.entries()) {
      turn.step(close.out, n);
      started.push(turn.newest("desk.windows.close"));
    }
    expect(started).toEqual(["c1", "c2", "c3"]);
    turn.hint("desk.windows.close", window("w1"), "c1");
    turn.hint("desk.windows.close", window("w3"), "c3");
    turn.hint("desk.windows.close", window("w2"), "c2");
    const rows = turn.rows();
    expect(rows.map((r) => r.key).sort()).toEqual(["window:w1", "window:w2", "window:w3"]);
    expect(rows.every((r) => r.calls === 1)).toBe(true);
  });

  it("a_call_into_a_mac_app_is_that_apps_row_outside_the_desk", () => {
    // ADR 0790: her Mac commands, and a computer call once its arguments name the app.
    const turn = new TurnModel("Draft the reply in Mail", 0);
    const find = call("c1", "desk.apple-mail.find", "desk", "Find mail");
    const click = call("c2", "endue.computer.click", "endue.computer", "Click");
    turn.step(find.out, 0);
    turn.step(click.out, 10);
    expect(turn.rows().map((r) => [r.key, r.name])).toEqual([
      ["app:os:com.apple.mail", "Mail"],
      ["app:endue.computer", "Computer"],
    ]);
    turn.hint("endue.computer.click", { app: { app: "com.apple.mail", window: 31 } }, "c2");
    expect(turn.rows()).toMatchObject([
      { key: "app:os:com.apple.mail", name: "Mail", os: "com.apple.mail", osWindow: 31, calls: 2 },
    ]);
  });

  it("her_work_in_a_folder_stands_as_her_last_call_there_does", () => {
    // ADR 0892: she looks where a file may be and tries again; the log under the row shows each.
    const turn = new TurnModel("Fix the build", 0);
    const look = call("c1", "desk.work.read", "desk.work", "작업 폴더: 파일 읽기");
    const again = call("c2", "desk.work.read", "desk.work", "작업 폴더: 파일 읽기");
    turn.step(look.out, 0);
    turn.step(look.back(false, "no such file"), 10);
    expect(turn.rows()).toMatchObject([
      { key: FOLDER_ROW, name: "작업 폴더", state: "failed", message: "no such file" },
    ]);
    turn.step(again.out, 20);
    turn.step(again.back(), 30);
    expect(turn.rows()).toMatchObject([{ state: "done", calls: 2 }]);
    expect(turn.rows()[0]?.message).toBeUndefined();
    expect(turn.counts().failed).toBe(0);
  });
});
