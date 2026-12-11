// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, $$, end, listening, mount, take, withMore } from "./harness";

/** The words of the sweep's buttons that show, or of those filled. */
const buttons = (filled = false) =>
  [...document.querySelectorAll<HTMLElement>(filled ? "#sweep .desk-btn-danger" : "#sweep button")]
    .filter((button) => !button.hidden && !button.closest("[hidden]"))
    .map((button) => button.textContent);

/** The fixture's Mac with two more left behind in the project's folder, of 600 MB and 100 MB. */
const leftovers = () =>
  withMore(
    listening(950, [4200], { command: "node worker.js", rss: 600 * 1024 }),
    listening(951, [4201], { command: "node queue.js", rss: 100 * 1024 }),
  );

const boxes = () => $$("#sweep input[type=checkbox]") as HTMLInputElement[];
const box = (pid: number) => $(`#sweep input[value="${pid}"]`) as HTMLInputElement;

describe("the sweep", () => {
  it("the sweep lists every left-behind process and checks nothing", async () => {
    const window = await mount({ computer: leftovers() });
    await window.pass(5 * 60_000, 2_000);
    await window.invoke("endue.ports.sweep");
    const { sweep } = window.app;
    expect($("#sweep").hasAttribute("open")).toBe(true);
    expect(sweep.items().map(({ pid }) => pid)).toEqual([810, 950, 951]);
    expect(sweep.items()[1]).toMatchObject({
      ports: [4200],
      memory: 600 * 2 ** 20,
      rule: "project-listener",
    });
    const text = $("#sweep").textContent ?? "";
    for (const part of ["4200", "4201", "600 MB", "100 MB", "5 minutes", "760 MB"])
      expect(text, part).toContain(part);
    expect(text).toContain("What started it is gone, but it still listens from the app folder.");

    // Nothing is checked, and the sum follows each check.
    expect(boxes().map(({ checked }) => checked)).toEqual([false, false, false]);
    expect(sweep.sum()).toBe(0);
    expect(buttons(true)).toEqual([]);
    box(950).click();
    expect(sweep.sum()).toBe(600 * 2 ** 20);
    box(951).click();
    expect(sweep.sum()).toBe(700 * 2 ** 20);
    box(950).click();
    expect(sweep.sum()).toBe(100 * 2 ** 20);
    expect($("#sweep").textContent).toContain("Checked: 100 MB");
    expect(buttons()).toEqual(["Cancel", "Stop"]);
    expect(buttons(true)).toEqual(["Stop"]);
    expect(window.signals).toEqual([]);
    window.close();
  });

  it("Stop runs PT-03's stop for the checked ones only, each with the same-process check, in one review", async () => {
    const window = await mount({ computer: leftovers() });
    $("#sweep-open").click();
    box(950).click();
    box(951).click();
    // 951 ends and another process starts under its pid before Stop.
    end(window.computer, 951);
    const again = { command: "node queue.js", started: "Sun Nov 29 09:00:01 2026" };
    take(window.computer, listening(951, [4201], again));
    await window.pass(2_000);

    void window.app.sweep.stop();
    await window.settle();
    expect($("#sweep").hasAttribute("open")).toBe(false);
    expect($("#stop").hasAttribute("open")).toBe(true);
    const { review } = window.app.stops;
    expect(review?.entries.map(({ pid }) => pid)).toEqual([950]);
    expect(review?.refused).toEqual([expect.objectContaining({ pid: 951, reason: "changed" })]);
    expect(window.signals.map(({ signal, pids }) => [signal, pids])).toEqual([["TERM", [950]]]);
    await window.pass(6_000);
    expect(review?.stopped.map(({ pid }) => pid)).toEqual([950]);
    expect(window.app.stops.records()).toHaveLength(1);
    window.close();
  });
});
