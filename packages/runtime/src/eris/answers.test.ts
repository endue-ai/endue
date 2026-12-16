// How Eris answers (ADR 0788): the person's choice of text only keeps every line of hers off her
// voice, whatever the profile says; Settings, Search Desk and "글로만 답해" or "말로 답해" (typed or
// spoken, in six languages, without a brain) switch it; her HUD line stays long enough to read.
import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { CORE_SETTINGS, ERIS_ANSWERS } from "../core/defaults";
import type { Mode } from "../modes/types";
import { GESTURES, routeOf } from "../propose/route";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import {
  ANSWER_TEXT,
  ANSWER_VOICE,
  answersFirst,
  answersIntent,
  inText,
  mountAnswers,
} from "./answers";
import { Hud, type HudView, LINGER_MS, READING_MS } from "./hud";
import { mannerOf } from "./manner";

function desk() {
  const store = new Store(emptyState("en"));
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const said: string[] = [];
  const defined = new Map<string, { run: (args?: unknown) => unknown; title: () => string }>();
  const commands = {
    define: (id: string, spec: { run: (args?: unknown) => unknown; title: () => string }) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    has: (id: string) => defined.has(id),
    run: async (id: string, args?: unknown) => defined.get(id)?.run(args),
  };
  const ctx = {
    store,
    eris: { say: (text: string) => said.push(text) },
    runtime: { settings, commands },
  } as unknown as ShellCtx;
  const off = mountAnswers(ctx);
  return { ctx, store, settings, said, defined, commands, off };
}

const mode = (voice: boolean) =>
  ({
    manifest: { id: "work" },
    eris: { manner: { interrupt: "all", voice, greeting: "" } },
  }) as unknown as Mode;

describe("how Eris answers", () => {
  it("hears text only and aloud again in the desk's six languages, and nothing else", () => {
    for (const line of [
      "글로만 답해",
      "글로만 답해줘.",
      "Answer in text only!",
      "文字で答えて",
      "只用文字回答",
      "Réponds par écrit",
      "Antworte nur mit Text",
    ])
      expect(answersIntent(line), line).toBe(ANSWER_TEXT);
    for (const line of [
      "말로 답해",
      "다시 말로 답해줘",
      "Answer aloud",
      "声で答えて",
      "用语音回答",
      "Réponds à voix haute",
      "Antworte laut",
    ])
      expect(answersIntent(line), line).toBe(ANSWER_VOICE);
    for (const line of ["글로 써서 메일 보내", "answer the email in text", "말로 해봐", ""])
      expect(answersIntent(line), line).toBeNull();
    expect(inText("text")).toBe(true);
    expect(inText("voice")).toBe(false);
    expect(inText(undefined)).toBe(false);
  });

  it("answers aloud by default; text only keeps her voice off whatever the profile says", () => {
    const { store, settings, off } = desk();
    expect(settings.get(ERIS_ANSWERS)).toBe("voice");
    expect(store.get().answersInText).not.toBe(true);
    store.set({ modes: [mode(true)], modeId: "work" });
    expect(mannerOf(store.get()).voice).toBe(true);
    settings.set(ERIS_ANSWERS, "text");
    expect(store.get().answersInText).toBe(true);
    expect(mannerOf(store.get())).toEqual({ interrupt: "all", voice: false, greeting: "" });
    settings.set(ERIS_ANSWERS, "voice");
    expect(store.get().answersInText).toBe(false);
    expect(mannerOf(store.get()).voice).toBe(true);
    // A profile that keeps her quiet stays quiet either way.
    store.set({ modes: [mode(false)] });
    expect(mannerOf(store.get()).voice).toBe(false);
    off();
  });

  it("two desk commands switch it and say so, on the screen once in text only", async () => {
    const { settings, said, defined, commands, off } = desk();
    expect(defined.get(ANSWER_TEXT)?.title()).toBe("Eris answers in text only");
    expect(defined.get(ANSWER_VOICE)?.title()).toBe("Eris answers aloud");
    await expect(commands.run(ANSWER_TEXT)).resolves.toEqual({ said: said[0] });
    expect(settings.get(ERIS_ANSWERS)).toBe("text");
    expect(said).toHaveLength(1);
    await commands.run(ANSWER_VOICE, { quiet: true });
    expect(settings.get(ERIS_ANSWERS)).toBe("voice");
    expect(said).toHaveLength(1);
    off();
    expect(defined.size).toBe(0);
  });

  it("a spoken line switches it without a brain; any other line goes to her answer", async () => {
    const { ctx, settings, said } = desk();
    const brain = vi.fn(async () => ({ text: "brain" }));
    const answer = answersFirst(ctx, brain);
    const reply = await answer("글로만 답해", () => {});
    expect(settings.get(ERIS_ANSWERS)).toBe("text");
    // Her answer is the line itself: said once, by the turn, not again by the command.
    expect(reply.text).toBeTruthy();
    expect(said).toEqual([]);
    expect(brain).not.toHaveBeenCalled();
    await expect(answer("내일 날씨 어때?", () => {})).resolves.toEqual({ text: "brain" });
    expect(brain).toHaveBeenCalledTimes(1);
  });

  it("a typed line goes straight to the switch, brain or not", () => {
    expect(routeOf("글로만 답해")).toEqual({ to: "answer-text" });
    expect(routeOf("answer aloud", false)).toEqual({ to: "answer-voice" });
    expect(GESTURES["answer-text"]).toBe(ANSWER_TEXT);
    expect(GESTURES["answer-voice"]).toBe(ANSWER_VOICE);
    expect(routeOf("글로 정리해서 보여줘").to).toBe("talk");
  });

  it("her HUD line stays long enough to read in text only, up to a limit", () => {
    let reading = false;
    const sent: Array<HudView | null> = [];
    const clock = new ManualClock();
    const hud = new Hud({
      host: { show: (view) => sent.push(view), reset: () => {}, acts: () => () => {} },
      on: () => true,
      lang: () => "en",
      clock,
      reading: () => reading,
    });
    const line = "x".repeat(100);
    hud.said(line);
    clock.advance(LINGER_MS + 10);
    expect(sent.at(-1)).toBeNull();
    reading = true;
    hud.said(line);
    clock.advance(LINGER_MS + 10);
    expect(sent.at(-1)?.line).toBe(line);
    clock.advance(100 * READING_MS - LINGER_MS);
    expect(sent.at(-1)).toBeNull();
    // A short line keeps the usual time; the longest the HUD shows stays under 10 s.
    hud.said("ok");
    clock.advance(LINGER_MS + 10);
    expect(sent.at(-1)).toBeNull();
    hud.said("y".repeat(400));
    clock.advance(140 * READING_MS - 10);
    expect(sent.at(-1)?.line).toHaveLength(140);
    clock.advance(20);
    expect(sent.at(-1)).toBeNull();
    hud.dispose();
  });
});
