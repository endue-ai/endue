// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COPIED_MS, MAX_REPORTS, reportCrashes, showLastCrash } from "./crashes";

const REPORT = { schema: 1, kind: "webview", message: "TypeError: x is undefined", apps: [] };

describe("crash reports from the shell's window (#322)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("an_uncaught_error_is_reported_once", async () => {
    const invoke = vi.fn(async (_command: string, _args?: Record<string, unknown>) => null);
    const stop = reportCrashes(window, invoke);
    const error = new TypeError("x is undefined");
    for (let n = 0; n < 3; n++)
      window.dispatchEvent(new ErrorEvent("error", { error, message: error.message }));
    const rejection = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejection, "reason", { value: new Error("lost") });
    window.dispatchEvent(rejection);
    for (let n = 0; n < 10; n++)
      window.dispatchEvent(
        new ErrorEvent("error", { error: new Error(`other ${n}`), message: `other ${n}` }),
      );
    expect(invoke).toHaveBeenCalledTimes(MAX_REPORTS);
    expect(invoke.mock.calls[0]).toEqual([
      "desk_crash",
      { message: "TypeError: x is undefined", stack: expect.stringContaining("x is undefined") },
    ]);
    expect(invoke.mock.calls[1]?.[1]).toMatchObject({
      message: "Unhandled rejection: Error: lost",
    });
    stop();
  });

  it("a_muted_error_without_an_error_object_reports_its_message_not_null", async () => {
    const invoke = vi.fn(async (_command: string, _args?: Record<string, unknown>) => null);
    const stop = reportCrashes(window, invoke);
    // Chromium's muted cross-origin error: `error` is null, only the message is left.
    window.dispatchEvent(new ErrorEvent("error", { error: null, message: "Script error." }));
    expect(invoke.mock.calls).toEqual([["desk_crash", { message: "Script error.", stack: "" }]]);
    stop();
  });

  it("an_error_before_the_desk_is_ready_is_not_reported_as_a_crash", async () => {
    // A fresh start's refused bridge call came before ready and was reported as a crash (#566).
    const invoke = vi.fn(async (_command: string, _args?: Record<string, unknown>) => null);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let started = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const stop = reportCrashes(window, invoke, ready);
    const early = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(early, "reason", { value: new Error("not a bridge request") });
    window.dispatchEvent(early);
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("early"), message: "early" }));
    expect(invoke).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([
      ["endue startup warning — Unhandled rejection: Error: not a bridge request"],
      ["endue startup warning — Error: early"],
    ]);
    started();
    await ready;
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("late"), message: "late" }));
    expect(invoke.mock.calls).toEqual([
      ["desk_crash", { message: "Error: late", stack: expect.stringContaining("late") }],
    ]);
    warn.mockRestore();
    stop();
  });

  it("a_report_from_last_time_shows_one_notice", async () => {
    const invoke = vi.fn(async (command: string) =>
      command === "take_last_crash" ? REPORT : null,
    );
    expect(await showLastCrash(document.body, invoke, async () => {})).toBe(true);
    const cards = document.querySelectorAll(".crash-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.querySelector(".crash-title")?.textContent).toBe(
      "endue quit unexpectedly last time.",
    );
    const labels = [...document.querySelectorAll(".crash-actions button")].map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(["Show report", "Copy"]);
    expect(invoke).toHaveBeenCalledWith("take_last_crash");
  });

  it("show_report_reveals_it_and_copy_copies_it", async () => {
    const copy = vi.fn(async () => {});
    await showLastCrash(document.body, async () => REPORT, copy);
    const [show, copyButton] = [
      ...document.querySelectorAll<HTMLButtonElement>(".crash-actions button"),
    ];
    const report = document.querySelector<HTMLPreElement>(".crash-report");
    expect(report?.hidden).toBe(true);
    show?.click();
    expect(report?.hidden).toBe(false);
    expect(JSON.parse(report?.textContent ?? "")).toEqual(REPORT);
    copyButton?.click();
    await vi.waitFor(() => expect(copyButton?.textContent).toBe("Copied"));
    expect(copy).toHaveBeenCalledWith(JSON.stringify(REPORT, null, 2));
    document.querySelector<HTMLButtonElement>(".crash-close")?.click();
    expect(document.querySelector(".crash-card")).toBeNull();
  });

  it("the_card_takes_focus_and_escape_gives_it_back (SH-14)", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    await showLastCrash(
      document.body,
      async () => REPORT,
      async () => {},
    );
    const card = document.querySelector<HTMLElement>(".crash-card");
    expect(card?.contains(document.activeElement)).toBe(true);
    card?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".crash-card")).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it("copy_says_copied_for_a_moment_and_a_failure_says_why (SH-14)", async () => {
    vi.useFakeTimers();
    try {
      await showLastCrash(
        document.body,
        async () => REPORT,
        async () => {},
      );
      const copyButton = document.querySelectorAll<HTMLButtonElement>(".crash-actions button")[1];
      copyButton?.click();
      await vi.waitFor(() => expect(copyButton?.textContent).toBe("Copied"));
      vi.advanceTimersByTime(COPIED_MS);
      expect(copyButton?.textContent).toBe("Copy");
    } finally {
      vi.useRealTimers();
    }
    document.body.replaceChildren();
    await showLastCrash(
      document.body,
      async () => REPORT,
      async () => {
        throw new Error("The clipboard is not available.");
      },
    );
    document.querySelectorAll<HTMLButtonElement>(".crash-actions button")[1]?.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.crash-card [role="status"]')?.textContent).toBe(
        "Could not copy it: The clipboard is not available. Show the report and select its text instead.",
      ),
    );
  });

  it("speaks_the_desk_language (SH-02)", async () => {
    await showLastCrash(
      document.body,
      async () => REPORT,
      async () => {},
      "ko",
    );
    expect(document.querySelector(".crash-title")?.textContent).toBe(
      "지난번에 endue가 예기치 않게 종료되었습니다.",
    );
    expect(document.querySelector(".crash-close")?.getAttribute("aria-label")).toBe("닫기");
  });

  it("no_report_no_notice", async () => {
    expect(
      await showLastCrash(
        document.body,
        async () => null,
        async () => {},
      ),
    ).toBe(false);
    expect(document.querySelector(".crash-card")).toBeNull();
  });
});
