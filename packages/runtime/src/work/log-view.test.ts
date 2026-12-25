// @vitest-environment jsdom
// What she does in a folder, in her turn's card (ADR 0892): the steps while she works and once she
// is done, a program with its output and Stop, the files that changed, and the Undo of the turn.
import { BridgeClient, type BridgeEvent, browserStub, type Language } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrainStep } from "../bridge/types";
import { mountTurns } from "../eris/turn";
import { REDO_HERS, UNDO_HERS } from "../eris/undo-intent";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { workFor } from "./state";
import { workFake } from "./testing";

afterEach(() => document.body.replaceChildren());
const settled = () => new Promise((done) => setTimeout(done));

/** A turn of hers on a desk that works in ~/code/desk. */
async function turn(lang: Language = "en", undo: unknown = { said: "Done.", done: true }) {
  let clock = 0;
  const store = new Store(emptyState(lang));
  const run = vi.fn(async (_id: string, _args?: unknown) => undo);
  const ctx = {
    store,
    platform: "mac",
    ticker: { now: () => clock },
    bridge: { brain: { stop: vi.fn() } },
    eris: { setState() {} },
    runtime: { commands: { run, watchRuns: () => () => undefined } },
  } as unknown as ShellCtx;
  const fake = workFake((event) => stub.emit(event), "folder");
  const stub = browserStub(fake.handlers);
  workFor(store).follow(new BridgeClient(stub));
  await settled();
  const turns = mountTurns(ctx);
  document.body.append(turns.card.el);
  const handle = turns.begin("fix the build");
  handle.hooks.started?.("t1");
  let calls = 0;
  /** A call of hers on the folder; what is returned answers it. */
  const call = (name: string, title: string) => {
    const step = {
      callId: `c${++calls}`,
      command: `desk.work.${name}`,
      provider: "desk.work",
      title: `Work folder: ${title}`,
    };
    handle.step({ kind: "tool", ...step } as BrainStep);
    return (said: string, ok = true) =>
      handle.step({
        kind: "tool-result",
        ...step,
        ok,
        ...(ok ? { gist: said } : { message: said }),
      } as BrainStep);
  };
  const ran = (data: object) =>
    stub.emit({ event: "work.run", data: { turnId: "t1", ...data } } as BridgeEvent);
  const start = (runId: string, command: string) =>
    ran({
      runId,
      kind: "started",
      run: { runId, command, folder: "~/code/desk", startedAt: "2026-12-22T00:00:00Z" },
    });
  const wrote = (...files: object[]) =>
    stub.emit({ event: "work.files", data: { turnId: "t1", files } } as BridgeEvent);
  const card = turns.card.el;
  const one = <T extends HTMLElement>(selector: string) => card.querySelector<T>(selector) as T;
  return {
    turns,
    handle,
    store,
    run,
    stub,
    card,
    call,
    ran,
    start,
    wrote,
    one,
    log: one(".work-log"),
    head: () => one<HTMLButtonElement>(".work-log .turn-row-main"),
    steps: () =>
      [...card.querySelectorAll<HTMLElement>(".work-step")].map((el) =>
        el.querySelector(".work-step-what")?.textContent?.trim(),
      ),
    later: (ms: number) => {
      clock += ms;
    },
  };
}

describe("her steps in a folder", () => {
  it("follow the folder's row, apart from the rows of her apps", async () => {
    const { log, call, card, head, handle, steps } = await turn();
    expect(log.hidden).toBe(true);
    handle.step({
      kind: "tool",
      callId: "m",
      command: "endue.mail.latest",
      provider: "endue.mail",
    });
    const read = call("read", "Read a file");
    expect(log.hidden).toBe(false);
    expect(head().textContent).toBe("Work folderdeskRead a file");
    expect(card.querySelectorAll(".turn-body > .turn-rows .turn-row")).toHaveLength(1);
    expect(steps()).toEqual(["Read a file"]);
    read("src/app.ts · 1–80");
    expect(steps()).toEqual(["src/app.ts · 1–80"]);
    // A listener hears what kind of step it was, too.
    expect(card.querySelector(".work-step")?.textContent).toBe("Read a file: src/app.ts · 1–80");
  });

  it("show the newest while she works, the earlier ones on a press", async () => {
    const { call, steps, one, head } = await turn();
    for (let n = 1; n <= 7; n += 1) call("read", "Read a file")(`src/${n}.ts`);
    expect(steps()).toEqual(["src/3.ts", "src/4.ts", "src/5.ts", "src/6.ts", "src/7.ts"]);
    const earlier = one(".work-earlier");
    expect(earlier.textContent).toBe("2 earlier steps");
    expect(head().getAttribute("aria-expanded")).toBe("false");
    const last = [...document.querySelectorAll(".work-step")].at(-1);
    earlier.click();
    expect(steps()).toHaveLength(7);
    expect(earlier.hidden).toBe(true);
    expect(head().getAttribute("aria-expanded")).toBe("true");
    // What was on screen stays the same element, so a press on it still lands.
    expect([...document.querySelectorAll(".work-step")].at(-1)).toBe(last);
  });

  it("fold into the row once she is done, which opens and folds them", async () => {
    const { call, steps, handle, head, later } = await turn();
    call("read", "Read a file")("a.ts");
    later(2500);
    call("search", "Search the files")("“foo” · 3");
    handle.end({ text: "It works." });
    expect(steps()).toEqual([]);
    expect(head().textContent).toBe("Work folderdesk2 steps · 2.5 s");
    head().click();
    expect(steps()).toEqual(["a.ts", "“foo” · 3"]);
    expect(head().getAttribute("aria-expanded")).toBe("true");
    head().click();
    expect(steps()).toEqual([]);
  });

  it("that failed say why, and the row is well when she went on", async () => {
    const { call, card, head } = await turn();
    call("read", "Read a file")("there is no file src/x.ts", false);
    const step = card.querySelector<HTMLElement>(".work-step");
    expect(step?.dataset.state).toBe("failed");
    expect(step?.textContent).toBe("Read a fileFailedthere is no file src/x.ts");
    expect(card.querySelector<HTMLElement>(".work-log .turn-row")?.dataset.state).toBe("failed");
    call("read", "Read a file")("src/y.ts");
    expect(card.querySelector<HTMLElement>(".work-log .turn-row")?.dataset.state).toBe("done");
    expect(head().textContent).toBe("Work folderdesk2 steps");
  });

  it("that wait for the person have the row's Review", async () => {
    const { call, card, handle } = await turn();
    call("run", "Run a command");
    handle.hooks.needs?.("a1", true);
    const row = card.querySelector<HTMLElement>(".work-log .turn-row");
    expect(row?.dataset.state).toBe("needs");
    expect(row?.querySelector('[data-act="review"]')?.textContent).toBe("Review");
  });

  it("speak the person's language", async () => {
    const { call, handle, head, wrote, one } = await turn("ko");
    call("edit", "파일 고치기")("소개.md +1 −1");
    wrote({ path: "문서/소개.md", change: "added", added: 1 });
    handle.end({ text: "고쳤어요." });
    expect(head().textContent).toContain("1단계");
    expect(one(".work-fold").textContent).toBe("파일 1개 변경+1");
    expect(one(".work-files").textContent).toBe("소개.md문서새 파일+1");
  });
});

describe("a program she runs", () => {
  it("shows its command, the last lines it prints, and stops on a press", async () => {
    const { call, start, ran, card, one, stub } = await turn();
    call("run", "Run a command");
    start("r1", "npm run dev");
    const step = card.querySelector<HTMLElement>(".work-step");
    expect(step?.querySelector("code")?.textContent).toBe("npm run dev");
    expect(step?.textContent).toContain("Running");
    expect(one(".work-out").hidden).toBe(true);
    const stop = [...card.querySelectorAll<HTMLButtonElement>(".work-step .btn")].at(-1);
    ran({ runId: "r1", kind: "output", text: "one\ntwo\nthree\nfour\n" });
    expect(one(".work-out").textContent).toBe("two\nthree\nfour");
    // Output between the press and the release leaves the button where it was.
    expect(stop?.isConnected).toBe(true);
    expect(stop?.getAttribute("aria-label")).toBe("Stop npm run dev");
    stop?.click();
    await settled();
    expect(stub.calls.filter((c) => c.method === "work.stop").map((c) => c.params)).toMatchObject([
      { runId: "r1" },
    ]);
  });

  it("that ended well is one line, and a press opens what it printed", async () => {
    const { call, start, ran, one } = await turn();
    const answer = call("run", "Run a command");
    start("r1", "npm test");
    ran({ runId: "r1", kind: "output", text: "1\n2\n3\n4\n5\n" });
    ran({ runId: "r1", kind: "ended", code: 0 });
    answer("npm test ✓");
    const line = one<HTMLButtonElement>(".work-step-line");
    expect(one(".work-out").hidden).toBe(true);
    expect(one(".work-step-how").textContent).toBe("");
    expect(line.getAttribute("aria-expanded")).toBe("false");
    line.click();
    expect(line.getAttribute("aria-expanded")).toBe("true");
    expect(one(".work-out").textContent).toBe("1\n2\n3\n4\n5");
    line.click();
    expect(one(".work-out").hidden).toBe(true);
  });

  it("that failed says its code and what it was kept from, with its last lines", async () => {
    const { call, start, ran, one, card } = await turn();
    call("run", "Run a command");
    start("r1", "npm install");
    ran({ runId: "r1", kind: "output", text: "npm error network\n" });
    ran({ runId: "r1", kind: "ended", code: 7, refused: ["registry.npmjs.org", "~/.npmrc"] });
    expect(card.querySelector<HTMLElement>(".work-step")?.dataset.state).toBe("failed");
    expect(one(".work-step-how").textContent).toBe("Exit code 7");
    expect(one(".work-step-note").textContent).toBe("Kept from registry.npmjs.org, ~/.npmrc");
    expect(one(".work-out").textContent).toBe("npm error network");
  });

  it("that a signal ended failed, and one she or the person stopped did not", async () => {
    const { call, start, ran, card } = await turn();
    const how = () => [...card.querySelectorAll(".work-step-how")].map((el) => el.textContent);
    call("run", "Run a command");
    start("r1", "a");
    ran({ runId: "r1", kind: "ended" });
    call("run", "Run a command");
    start("r2", "b");
    ran({ runId: "r2", kind: "ended", stopped: true });
    expect(how()).toEqual(["Failed", "Stopped"]);
  });

  it("that still runs stays in sight after the turn", async () => {
    const { call, start, ran, steps, handle, one } = await turn();
    call("read", "Read a file")("a.ts");
    const answer = call("run", "Run a command");
    start("r1", "npm run dev");
    answer("npm run dev …");
    handle.end({ text: "It runs on port 3000." });
    expect(steps()).toEqual(["npm run dev"]);
    ran({ runId: "r1", kind: "output", text: "GET /\n" });
    expect(one(".work-out").textContent).toBe("GET /");
    ran({ runId: "r1", kind: "ended", code: 0 });
    expect(steps()).toEqual([]);
  });
});

describe("the files her work changed", () => {
  it("are counted while she works and listed once she is done, five at first", async () => {
    const { call, wrote, one, handle, card, run } = await turn();
    call("patch", "Change files")("a, b +3 −1");
    wrote(
      { path: "src/deep/app.ts", change: "changed", added: 3, removed: 1 },
      { path: "new.ts", change: "added", added: 20 },
      { path: "old.ts", change: "deleted", removed: 9 },
      { path: "a.ts", change: "moved", to: "lib/a.ts" },
      { path: "logo.png", change: "changed" },
      { path: "z.ts", change: "changed", added: 1 },
    );
    expect(one(".work-fold").textContent).toBe("6 files changed+24 −10");
    expect(one(".work-files")).toBeNull();
    handle.end({ text: "Done." });
    const rows = () => [...card.querySelectorAll(".work-file")].map((el) => el.textContent);
    expect(rows()).toEqual([
      "app.tssrc/deep+3 −1",
      "new.tsnew+20",
      "old.tsdeleted−9",
      "a.tsnow lib/a.ts",
      "logo.png",
    ]);
    const rest = [...card.querySelectorAll<HTMLButtonElement>(".work-changed .work-earlier")].at(
      -1,
    );
    expect(rest?.textContent).toBe("1 more file");
    rest?.click();
    expect(rows()).toHaveLength(6);
    // A press opens the file where it is now; one that is gone opens nothing.
    const files = [...card.querySelectorAll<HTMLElement>(".work-file")];
    files[0]?.click();
    files[3]?.click();
    expect(files[2]?.tagName).toBe("DIV");
    expect(run.mock.calls).toEqual([
      ["desk.files.open", { path: "~/code/desk/src/deep/app.ts" }],
      ["desk.files.open", { path: "~/code/desk/lib/a.ts" }],
    ]);
  });

  it("fold and open as the person says, while she works too", async () => {
    const { call, wrote, one, handle } = await turn();
    call("edit", "Change a file")("a.ts +1");
    wrote({ path: "a.ts", change: "changed", added: 1 });
    one(".work-fold").click();
    expect(one(".work-fold").getAttribute("aria-expanded")).toBe("true");
    expect(one(".work-files").childElementCount).toBe(1);
    one(".work-fold").click();
    handle.end({ text: "Done." });
    expect(one(".work-files")).toBeNull();
  });

  it("go back with the turn's own Undo, and come again with Redo", async () => {
    const { call, wrote, one, handle, run } = await turn();
    call("edit", "Change a file")("a.ts +1");
    wrote({ path: "a.ts", change: "changed", added: 1 });
    const undo = () => one<HTMLButtonElement>('[data-key="work-undo"]');
    expect(undo()).toBeNull();
    handle.end({ text: "Done." });
    expect(undo().textContent).toBe("Undo changes");
    undo().click();
    expect(undo().disabled).toBe(true);
    await settled();
    expect(run).toHaveBeenLastCalledWith(UNDO_HERS, { turn: "t1" });
    expect(undo().textContent).toBe("Redo changes");
    expect(one(".work-fold").textContent).toContain("undone");
    undo().click();
    await settled();
    expect(run).toHaveBeenLastCalledWith(REDO_HERS, { turn: "t1" });
    expect(undo().textContent).toBe("Undo changes");
  });

  it("stay as they are when a later change keeps them from going back, and say why", async () => {
    const { call, wrote, one, handle, run } = await turn("en", {
      said: "I undid nothing: a.ts changed after me.",
      done: false,
    });
    call("edit", "Change a file")("a.ts +1");
    wrote({ path: "a.ts", change: "changed", added: 1 });
    handle.end({ text: "Done." });
    expect(one(".work-kept")).toBeNull();
    one('[data-key="work-undo"]').click();
    await settled();
    expect(one('[data-key="work-undo"]').textContent).toBe("Undo changes");
    expect(one<HTMLButtonElement>('[data-key="work-undo"]').disabled).toBe(false);
    expect(one(".work-fold").textContent).not.toContain("undone");
    expect(one(".work-kept").textContent).toBe("I undid nothing: a.ts changed after me.");
    run.mockRejectedValueOnce(new Error("the desk is closing"));
    one('[data-key="work-undo"]').click();
    expect(one(".work-kept")).toBeNull();
    await settled();
    const failed = one('[role="alert"]');
    expect(failed.querySelector(".desk-error-title")?.textContent).toMatch(
      /^The changes were not undone\. /,
    );
    expect(failed.querySelector("details pre")?.textContent).toBe("the desk is closing");
    run.mockResolvedValueOnce({ said: "I undid a.ts.", done: true });
    one('[data-key="work-undo"]').click();
    await settled();
    expect(one('[data-key="work-undo"]').textContent).toBe("Redo changes");
    expect(one('.work-kept, [role="alert"]')).toBeNull();
  });

  it("have no Undo where only a program changed them", async () => {
    const { call, start, ran, wrote, one, handle } = await turn();
    const answer = call("run", "Run a command");
    start("r1", "npm run format");
    ran({ runId: "r1", kind: "ended", code: 0 });
    answer("npm run format ✓");
    wrote({ path: "a.ts", change: "changed", added: 1 });
    handle.end({ text: "Done." });
    expect(one(".work-fold").textContent).toContain("1 file changed");
    expect(one('[data-key="work-undo"]')).toBeNull();
  });
});

it("a long answer read on in a conversation without a folder names none", async () => {
  const { turns, call, store, head, steps } = await turn();
  call("read", "Read a file")("a.ts");
  expect(head().textContent).toBe("Work folderdesk1 step");
  await workFor(store).end();
  // The turn that worked there keeps the folder's name; the next one has none to name.
  call("read", "Read a file")("b.ts");
  expect(head().textContent).toBe("Work folderdesk2 steps");
  const next = turns.begin("list the mails");
  const step = {
    callId: "m1",
    command: "desk.work.output",
    provider: "desk.work",
    title: "Long answer: read on",
  };
  next.step({ kind: "tool", ...step });
  expect(head().textContent).toBe("Long answerRead on");
  next.step({ kind: "tool-result", ...step, ok: true, gist: "lines 201–400 of 900" });
  expect(head().textContent).toBe("Long answer1 step");
  expect(steps()).toEqual(["lines 201–400 of 900"]);
});

it("a new turn begins with an empty log, and news of the last one leaves it alone", async () => {
  const { turns, call, start, ran, wrote, log, steps, one } = await turn();
  call("run", "Run a command");
  start("r1", "npm run dev");
  const next = turns.begin("and now?");
  next.hooks.started?.("t2");
  expect(log.hidden).toBe(true);
  ran({ runId: "r1", kind: "output", text: "late\n" });
  wrote({ path: "late.ts", change: "added" });
  expect(steps()).toEqual([]);
  expect(one(".work-changed").hidden).toBe(true);
});
