/**
 * Acceptance tests of #1826 (ADR 0871): her spoken turn as the desk's own page shows it, at her
 * seat. The desk hears what the HUD over other apps would show of her turn, by the same rules, but
 * whatever Listening, `desk.eris.hud` and the shell's host say: the desk's page is hers. It hears
 * nothing at rest, a woken ear and the words heard so far, her thinking with how far along she is
 * and what she does behind (without its picture), her answer until `LINGER_MS` after she stopped
 * speaking, a question for `ASKING_MS`, a failure as a problem; and nothing twice.
 */
import { describe, expect, test } from "vitest";
import { ManualClock } from "../clock";
import { ASKING_MS, Hud, type HudDeps, type HudHost, type HudView, LINGER_MS } from "./hud";

function setup(over: Partial<HudDeps> = {}) {
  const clock = new ManualClock();
  const desk: Array<HudView | null> = [];
  const hud = new Hud({
    on: () => false,
    lang: () => "en",
    clock,
    desk: (view) => desk.push(view),
    ...over,
  });
  return { clock, hud, desk, last: () => desk.at(-1) ?? null };
}

describe("the desk's turn, with no host and Listening off", () => {
  test("at rest it hears nothing", () => {
    const { hud, desk } = setup();
    hud.tick("off", null);
    hud.tick("off", null);
    expect(desk).toEqual([]);
  });

  test("a woken ear shows listening, then the words heard so far", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", heard: "", line: "", lang: "en" });
    hud.hearing("Find the contract");
    expect(last()).toMatchObject({ ring: "listening", heard: "Find the contract" });
    hud.hearing("  Find the contract Jamie sent last week ");
    expect(last()?.heard).toBe("Find the contract Jamie sent last week");
  });

  test("hands-free listening that never stops shows only once words come", () => {
    const { hud, clock, last } = setup();
    hud.tick("listening", null);
    clock.advance(LINGER_MS + 10);
    expect(last()).toBeNull();
    hud.hearing("슬랙 열어");
    expect(last()).toMatchObject({ ring: "listening", heard: "슬랙 열어" });
  });

  test("while she thinks: the words she took, how far along she is, what she does behind", () => {
    const { hud, last } = setup({
      behind: () => ({ text: "Working in Mail", picture: "data:image/png;base64,AAAA" }),
    });
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("Find the contract");
    hud.tick("thinking", null);
    expect(last()).toMatchObject({ ring: "thinking", heard: "Find the contract" });
    // The window's picture is the HUD's, over other apps; the seat says the words only.
    expect(last()?.behind).toEqual({ text: "Working in Mail" });
    hud.progress({ text: "Looking in Mail and Files", percent: 40 });
    expect(last()?.progress).toEqual({ text: "Looking in Mail and Files", percent: 40 });
  });

  test("a typed line thinks without words heard", () => {
    const { hud, last } = setup();
    hud.tick("thinking", null);
    expect(last()).toMatchObject({ ring: "thinking", heard: "" });
  });

  test("her answer stays LINGER_MS from when she stopped speaking, then none", () => {
    const { hud, clock, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.tick("thinking", null);
    hud.said("Found it: the services agreement.");
    hud.tick("speaking", null);
    expect(last()).toMatchObject({ ring: "speaking", line: "Found it: the services agreement." });
    clock.advance(LINGER_MS * 2);
    expect(last()?.ring).toBe("speaking");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "done", line: "Found it: the services agreement." });
    clock.advance(LINGER_MS - 100);
    expect(last()?.ring).toBe("done");
    // No frame comes: its own timer ends it.
    clock.advance(200);
    expect(last()).toBeNull();
  });

  test("a question stays ASKING_MS, and a failure shows as a problem", () => {
    const { hud, clock, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.shown("Which receipt, the taxi or the lunch?", "asking");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "asking", line: "Which receipt, the taxi or the lunch?" });
    clock.advance(LINGER_MS + 100);
    expect(last()?.ring).toBe("asking");
    clock.advance(ASKING_MS);
    expect(last()).toBeNull();
    hud.woke();
    hud.tick("listening", null);
    hud.said("The connection dropped.", true);
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "problem", line: "The connection dropped." });
  });

  test("a heard line that handed work on shows as working", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.shown("Muse is on it", "working");
    hud.tick("off", null);
    expect(last()).toMatchObject({ ring: "working", line: "Muse is on it" });
  });

  test("an overlong line is one line, cut short", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.said(`${"가".repeat(300)}\n다음 줄`);
    const line = last()?.line ?? "";
    expect(line.length).toBeLessThanOrEqual(140);
    expect(line).not.toContain("\n");
    expect(line.endsWith("…")).toBe(true);
  });

  test("a frame that changes nothing sends nothing", () => {
    const { hud, desk } = setup();
    hud.woke();
    hud.tick("listening", null);
    const count = desk.length;
    for (let i = 0; i < 30; i += 1) hud.tick("listening", null);
    hud.hearing("");
    expect(desk.length).toBe(count);
  });
});

describe("beside the HUD over other apps", () => {
  test("the host's views are as before while the desk hears the turn", () => {
    const sent: Array<HudView | null> = [];
    const host: HudHost = { show: (view) => sent.push(view), acts: () => () => {} };
    let on = true;
    const { hud, last } = setup({ host, on: () => on });
    hud.woke();
    hud.tick("listening", null);
    hud.hearing("Fill in the expense form");
    expect(sent.at(-1)).toMatchObject({ ring: "listening", heard: "Fill in the expense form" });
    expect(last()).toMatchObject({ ring: "listening", heard: "Fill in the expense form" });
    // Listening off: the HUD over other apps hides, the desk's page still shows her turn.
    on = false;
    hud.refresh();
    expect(sent.at(-1)).toBeNull();
    hud.tick("thinking", null);
    expect(sent.at(-1)).toBeNull();
    expect(last()?.ring).toBe("thinking");
  });

  test("the desk hears the turn's end when the HUD is let go", () => {
    const { hud, last } = setup();
    hud.woke();
    hud.tick("listening", null);
    hud.dispose();
    expect(last()).toBeNull();
  });
});
