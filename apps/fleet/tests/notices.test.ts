// @vitest-environment jsdom
// Fleet's notices (ADR 0543): one per run as it enters Needs you for a reason whose switch is on,
// none about what the person looks at, one for a burst, withdrawn when the run is answered, told
// once more when asked, in the desk's language from the catalogs.
import { afterEach, describe, expect, it } from "vitest";
import { ago, mount, OBSERVED, pass, RUNS, run } from "./harness";

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

const started = async (options: Parameters<typeof mount>[0] = {}) => {
  const page = await mount({ runs: [], ...options });
  close = page.close;
  return page;
};
const now = () => new Date().toISOString();

/** Runs as they come to need the person, on the clock of the moment they are made. */
const approval = (id: string, extra: Record<string, unknown> = {}) =>
  run(id, "waiting", {
    title: "Deploy the site",
    waitingFor: "approval",
    approval: `ap-${id}`,
    command: "git push",
    updatedAt: now(),
    activeAt: now(),
    ...extra,
  });
const asking = (id: string, extra: Record<string, unknown> = {}) =>
  run(id, "waiting", {
    title: "Pick a database",
    agent: "codex",
    waitingFor: "answer",
    question: "Postgres or SQLite?",
    updatedAt: now(),
    ...extra,
  });
const failed = (id: string, extra: Record<string, unknown> = {}) =>
  run(id, "failed", { title: "Fix the login", result: "3 tests failed", endedAt: now(), ...extra });
const done = (id: string, ranFor: number, extra: Record<string, unknown> = {}) =>
  run(id, "done", {
    title: "Open the PR",
    result: "Opened PR 12",
    startedAt: new Date(Date.now() - ranFor * 1000).toISOString(),
    endedAt: now(),
    ...extra,
  });
const busy = (id: string, extra: Record<string, unknown> = {}) =>
  run(id, "running", { activeAt: now(), updatedAt: now(), ...extra });
/** A running run as Fleet starts, last active `minutes` before the tests' clock. */
const idle = (id: string, minutes = 0) =>
  run(id, "running", { activeAt: ago(minutes), updatedAt: ago(minutes) });

describe("Fleet's notices", () => {
  it("one notice per run per reason", async () => {
    // What already needed the person when Fleet started is where it starts from.
    const first = await started({ runs: RUNS });
    expect(first.notices).toEqual([]);
    first.close();

    const { host, notices, dismissed } = await started({ runs: [idle("a")] });
    host.upsert(approval("a"));
    await pass();
    expect(notices).toEqual([
      {
        id: "n-1",
        title: "claude",
        body: "Waiting for your approval: git push",
        action: { label: "Review", command: "desk.fleet.review", args: { run: "a" } },
        scope: { permission: "ui:notify" },
      },
    ]);
    // Staying in Needs you, even as the run changes, says nothing more.
    host.upsert(approval("a", { title: "Deploy the site again" }));
    await pass(2000);
    expect(notices).toHaveLength(1);
    // Leaving withdraws it; entering again for the same reason is one more.
    host.upsert(busy("a"));
    await pass();
    expect(dismissed()).toEqual(["n-1"]);
    host.upsert(approval("a"));
    await pass();
    expect(notices.map((notice) => notice.body)).toEqual([
      "Waiting for your approval: git push",
      "Waiting for your approval: git push",
    ]);
    // A question asked by the same run is another reason.
    host.upsert(asking("a", { agent: "claude" }));
    await pass();
    expect(notices.at(-1)).toMatchObject({
      title: "claude",
      body: "Asks you: Postgres or SQLite?",
      action: { label: "Open", command: "desk.fleet.open-run", args: { run: "a" } },
    });
    expect(dismissed()).toEqual(["n-1", "n-2"]);
  });

  it("four runs within ten seconds are one notice", async () => {
    const { host, notices, standing } = await started();
    host.upsert(approval("a"));
    await pass(2000);
    host.upsert(asking("b"));
    await pass(2000);
    host.upsert(failed("c", { agent: "eris" }));
    await pass(2000);
    expect(standing()).toHaveLength(3);
    host.upsert(done("d", 600));
    await pass();
    expect(standing()).toEqual([
      "4 runs need you: claude: approval, codex: question, eris: failed, claude: finished",
    ]);
    expect(notices.at(-1)?.action).toEqual({
      label: "Open",
      command: "desk.fleet.open",
      args: { type: "attention" },
    });

    // A fifth a minute later is a burst of its own.
    await pass(60_000, 10_000);
    host.upsert(failed("e", { agent: "codex" }));
    await pass();
    expect(standing()).toEqual([
      "4 runs need you: claude: approval, codex: question, eris: failed, claude: finished",
      "codex: Failed: 3 tests failed",
    ]);
  });

  it("nothing is said about what the person is looking at", async () => {
    const { host, notices, page, desk, calls } = await started({ runs: [idle("a"), idle("b")] });
    // Its card on Fleet's board, shown and with the keys.
    await host.invoke("desk.fleet.open");
    page.focused = true;
    host.upsert(approval("a"));
    await pass();
    expect(notices).toEqual([]);
    page.focused = false;

    // Its local agent's screen in the window in focus.
    desk.windows = [{ id: "w1", focused: true, panes: [{ view: "local:codex", focused: true }] }];
    host.upsert(asking("q1"));
    await pass();
    expect(notices).toEqual([]);
    // The terminal is not asked while its window is not the one in focus.
    expect(calls.map((call) => call.id)).not.toContain("endue.terminal.sessions");

    // Its terminal tab, on screen in the terminal's window in focus.
    desk.windows = [
      { id: "w2", focused: true, panes: [{ view: "main", app: "endue.terminal", focused: true }] },
    ];
    desk.sessions = [
      { session: "s1", title: "zsh", cwd: "/work/db", running: true, shown: true },
      { session: "s2", title: "zsh", cwd: "/work/site", running: true, shown: false },
    ];
    host.upsert(asking("q2", { source: OBSERVED, cwd: "/work/db" }));
    await pass();
    expect(notices).toEqual([]);

    // What is not in view is told.
    host.upsert(asking("q3", { source: OBSERVED, cwd: "/work/site" }));
    await pass();
    expect(notices.map((notice) => notice.title)).toEqual(["codex"]);
  });

  it("each reason has its switch", async () => {
    const page = await started({ runs: [idle("q", 9)] });
    // Done in thirty seconds is shorter than notify-after; ten minutes is not.
    page.host.upsert(done("short", 30));
    page.host.upsert(done("long", 600));
    page.host.upsert(failed("f"));
    await pass();
    // A run gone quiet is told only when asked.
    await pass(60_000, 10_000);
    expect(page.notices.map((notice) => notice.body).sort()).toEqual([
      "Failed: 3 tests failed",
      "Finished: Opened PR 12",
    ]);
    page.close();

    const other = await started({
      runs: [idle("q", 9)],
      settings: { "notify-failed": false, "notify-quiet": true, "notify-after": 10 },
    });
    other.host.upsert(failed("f"));
    other.host.upsert(done("short", 30));
    await pass();
    await pass(60_000, 10_000);
    expect(other.notices.map((notice) => notice.body)).toEqual([
      "Finished: Opened PR 12",
      "No activity for 10 minutes: Run q",
    ]);
  });

  it("a notice is withdrawn when the run is answered", async () => {
    const { host, calls, notices, dismissed, open, element } = await started({
      runs: [idle("a")],
    });
    host.upsert(approval("a"));
    host.upsert(failed("f"));
    await pass();
    expect(notices.map((notice) => notice.id)).toEqual(["n-1", "n-2"]);

    // A standing approval's notice opens its review; another's, the board at its run.
    expect(await open("n-1")).toEqual({ opened: "review" });
    expect(calls.at(-1)).toEqual({ id: "endue.permissions.review", args: { approval: "ap-a" } });
    expect(await open("n-2")).toEqual({ opened: "run" });
    expect(host.visible).toBe(true);
    const board = element() as unknown as { activeRow: { key: string } | null };
    expect(board.activeRow?.key).toBe("f");

    // Approved from another window: the notice goes, and its remains open the board.
    host.upsert(busy("a"));
    await pass();
    expect(dismissed()).toEqual(["n-1"]);
    expect(await open("n-1")).toEqual({ opened: "board" });
    expect(element().getAttribute("type")).toBe("attention");
    expect(await open("n-404")).toEqual({ opened: "board" });
  });

  it("the reminder fires once", async () => {
    const { host, notices, dismissed } = await started({
      runs: [idle("a"), idle("b")],
      settings: { "remind-after": 5 },
    });
    host.upsert(approval("a"));
    host.upsert(asking("b"));
    await pass();
    expect(notices).toHaveLength(2);
    // b is answered in its terminal; a still waits.
    host.upsert(busy("b"));
    await pass(5 * 60_000, 30_000);
    expect(notices.map((notice) => notice.body)).toEqual([
      "Waiting for your approval: git push",
      "Asks you: Postgres or SQLite?",
      "Waiting for your approval: git push",
    ]);
    expect(dismissed()).toEqual(["n-2", "n-1"]);
    await pass(30 * 60_000, 60_000);
    expect(notices).toHaveLength(3);
  });

  it("the text comes from the catalogs", async () => {
    const { host, notices } = await started({ runs: [idle("a"), idle("b")] });
    const question = `Which\u0007 database\n\tfor ${"x".repeat(400)}`;
    host.upsert(asking("a", { question }));
    await pass();
    host.language("ko");
    await pass();
    host.upsert(asking("b", { question }));
    await pass();
    const [english = "", korean = ""] = notices.map((notice) => notice.body ?? "");
    expect(english).toMatch(/^Asks you: Which database for x+…$/u);
    expect(korean).toMatch(/^질문: Which database for x+…$/u);
    for (const body of [english, korean]) {
      expect([...body]).toHaveLength(300);
      // biome-ignore lint/suspicious/noControlCharactersInRegex: what must not be there.
      expect(body).not.toMatch(/[\u0000-\u001f\u007f]/u);
    }
  });
});
