// @vitest-environment jsdom
// Settings › Advanced › End of speech (ADR 0880, ADR 0882) and Memories by meaning (ADR 0994): what
// a model the desk takes on its own is, where it comes from and the licences it comes under in full,
// its download as the desk takes it, each next step as a button, and on or off.

import { afterEach, expect, it, vi } from "vitest";
import type { KeptModelStatus } from "../eris/kept-model";
import {
  type KeptModelGroup,
  LINE_END,
  MEANING,
  mountKeptModelSettings,
  noticeParagraphs,
} from "./eris-kept-model";

const SIZE = 32_411_198;
const NOTICE = [
  "desk-turn runs a model the desk downloads only after",
  "the person says yes.",
  "",
  "=".repeat(80),
  "Smart Turn",
  "",
  "BSD 2-Clause License",
  "",
  "Copyright (c) 2024–2025, Daily",
  "",
  "1. Redistributions of source code must retain the above copyright notice, this",
  "   list of conditions and the following disclaimer.",
  "",
  "MIT License",
].join("\n");
const PARAGRAPHS = [
  "desk-turn runs a model the desk downloads only after the person says yes.",
  "Smart Turn",
  "BSD 2-Clause License",
  "Copyright (c) 2024–2025, Daily",
  "1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.",
  "MIT License",
];
const model = (more: Partial<KeptModelStatus> = {}): KeptModelStatus => ({
  version: "f766f81d3cfdf7737ac64aad813d91bbfd56bf93",
  local: false,
  phase: "idle",
  size: SIZE,
  received: 0,
  notice: NOTICE,
  ...more,
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Lang = "ko" | "en" | "ja" | "zh" | "fr" | "de";

/** The group over a command that answers `answers` in turn, then the last one again. */
const group = (language: Lang, ...answers: (KeptModelStatus | null)[]) =>
  groupOf(LINE_END, language, ...answers);

function groupOf(of: KeptModelGroup, language: Lang, ...answers: (KeptModelStatus | null)[]) {
  const run = vi.fn(async (_id: string, _args?: unknown) =>
    answers.length > 1 ? answers.shift() : answers[0],
  );
  const drawn = mountKeptModelSettings({ model: of, commands: { run } as never, language });
  const button = (key: string) => drawn.el.querySelector<HTMLButtonElement>(`[data-key=${key}]`);
  const shown = (key: string) => button(key)?.hidden === false;
  const status = () => drawn.el.querySelector("[role=status]")?.textContent ?? "";
  return { ...drawn, run, button, shown, status };
}

it("while the desk downloads it on its own it names it, its size, source and licences, and offers no Download", async () => {
  const coming = model({ local: true, phase: "downloading", received: 8_000_000 });
  const g = group("en", coming, model({ local: false }));
  try {
    await vi.waitFor(() => expect(g.status()).toBe("Downloading the model."));
    for (const words of [
      "Smart Turn v3.2",
      "Daily",
      "32 MB",
      "Hugging Face",
      "on its own",
      "BSD 2-Clause",
      "MIT License",
      "OpenAI",
    ])
      expect(g.el.textContent).toContain(words);
    expect(g.button("download")).toBeNull();
    expect(g.shown("stop")).toBe(true);
    for (const key of ["on", "off", "remove", "retry"]) expect(g.shown(key)).toBe(false);
    // The licences in full, a row of their own, one line per paragraph however narrow the window.
    const licences = g.el.querySelector("details");
    expect(licences?.closest<HTMLElement>(".settings-row")?.hidden).toBe(false);
    expect(licences?.open).toBe(false);
    expect([...(licences?.querySelectorAll("p") ?? [])].map((p) => p.textContent)).toEqual(
      PARAGRAPHS,
    );
    // The buttons sit together, apart from the words.
    expect(g.button("stop")?.parentElement?.className).toBe("settings-row-actions");
    // Stop is the person's no: the model is off, and Turn on brings it back.
    g.button("stop")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("Off. Eris goes by your words alone."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.lineEnd", { action: "stop" });
    expect([g.shown("on"), g.shown("stop"), g.shown("remove")]).toEqual([true, false, false]);
  } finally {
    g.dispose();
  }
});

it("turned off before it came, it offers Turn on, which downloads it", async () => {
  const g = group("en", model(), model({ local: true, phase: "downloading" }));
  try {
    await vi.waitFor(() => expect(g.status()).toBe("Off. Eris goes by your words alone."));
    expect(g.shown("on")).toBe(true);
    g.button("on")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("Downloading the model."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.lineEnd", { action: "on" });
  } finally {
    g.dispose();
  }
  // A yes the desk cannot download on (safe mode, offline) says so, with nothing to press.
  const waiting = group("en", model({ local: true }));
  try {
    await vi.waitFor(() => expect(waiting.status()).toBe("The model is not on this computer."));
    for (const key of ["on", "off", "remove", "retry", "stop"])
      expect(waiting.shown(key)).toBe(false);
  } finally {
    waiting.dispose();
  }
});

it("with the model here it is on after the yes, and can be turned off and on and removed", async () => {
  const on = model({ local: true, phase: "ready", received: SIZE });
  const off = { ...on, local: false };
  const g = group("en", on, off, on);
  try {
    await vi.waitFor(() =>
      expect(g.status()).toBe("On. Eris hears when you have finished speaking."),
    );
    expect([g.shown("off"), g.shown("on"), g.shown("remove"), g.shown("stop")]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    g.button("off")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("Off. Eris goes by your words alone."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.lineEnd", { action: "off" });
    expect([g.shown("off"), g.shown("on")]).toEqual([false, true]);
    g.button("on")?.click();
    await vi.waitFor(() => expect(g.shown("off")).toBe(true));
  } finally {
    g.dispose();
  }
});

it("speaks Korean, says a failed download, and keeps its licences hidden without a text", async () => {
  const g = group("ko", model({ local: true, phase: "error", notice: undefined }));
  try {
    await vi.waitFor(() =>
      expect(g.status()).toBe(
        "다운로드하지 못했습니다. 데스크가 나중에 알아서 다시 시도하며, 지금 다시 시도할 수도 있습니다.",
      ),
    );
    expect(g.el.querySelector("h3")?.textContent).toBe("말 끝 알아듣기");
    expect(g.shown("retry")).toBe(true);
    expect(g.el.querySelector("details")?.closest<HTMLElement>(".settings-row")?.hidden).toBe(true);
  } finally {
    g.dispose();
  }
  const failing = mountKeptModelSettings({
    model: LINE_END,
    commands: { run: vi.fn(async () => Promise.reject(new Error("no"))) } as never,
    language: "en",
  });
  try {
    await vi.waitFor(() =>
      expect(failing.el.querySelector("[role=status]")?.textContent).toBe(
        "Could not save this choice. Try again.",
      ),
    );
  } finally {
    failing.dispose();
  }
});

it("reads a notice's paragraphs whole: no rules, no wrapped lines, nothing empty", () => {
  expect(noticeParagraphs(NOTICE)).toEqual(PARAGRAPHS);
  expect(noticeParagraphs("")).toEqual([]);
  expect(noticeParagraphs("\n\n====\n\n  one\r\n  two  \n\n\n\nthree")).toEqual([
    "one two",
    "three",
  ]);
});

it("memory's model waits until there is more to remember, and can be turned on at once", async () => {
  const waiting = model({ size: 137_000_384, notice: "MIT License", undecided: true });
  const coming = { ...waiting, undecided: undefined, local: true, phase: "downloading" as const };
  const g = groupOf(MEANING, "en", waiting, coming);
  try {
    await vi.waitFor(() =>
      expect(g.status()).toBe(
        "Not downloaded yet. The desk downloads it on its own once Eris remembers more.",
      ),
    );
    expect(g.el.dataset.setting).toBe("eris-meaning");
    expect(g.el.querySelector("h3")?.textContent).toBe("Memories by meaning");
    for (const words of ["Bekko Embedding v1", "Yuichi Tateno", "137 MB", "Hugging Face", "mmBERT"])
      expect(g.el.textContent).toContain(words);
    // What leaves the computer is said, not only what stays.
    for (const words of ["stays on this computer", "goes to the brain that answers", "two earlier"])
      expect(g.el.textContent).toContain(words);
    expect([g.shown("on"), g.shown("off"), g.shown("remove")]).toEqual([true, false, false]);
    g.button("on")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("Downloading the model."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.meaning", { action: "on" });
  } finally {
    g.dispose();
  }
});

it("memory's model says whether meaning or words alone find a memory, and a no is no waiting", async () => {
  const here = model({ local: true, phase: "ready", notice: "MIT License" });
  const g = groupOf(MEANING, "ko", here, { ...here, local: false });
  try {
    await vi.waitFor(() => expect(g.status()).toBe("켜짐. Eris가 단어와 뜻으로 기억을 찾습니다."));
    g.button("off")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("꺼짐. Eris가 단어로만 기억을 찾습니다."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.meaning", { action: "off" });
  } finally {
    g.dispose();
  }
  const removed = groupOf(MEANING, "ko", model());
  try {
    await vi.waitFor(() => expect(removed.status()).toBe("꺼짐. Eris가 단어로만 기억을 찾습니다."));
  } finally {
    removed.dispose();
  }
});

it.each(["ko", "en", "ja", "zh", "fr", "de"] as const)(
  "both groups say everything in %s, the size put in",
  async (language) => {
    for (const of of [LINE_END, MEANING]) {
      const g = groupOf(of, language, model({ local: true, phase: "error" }));
      try {
        await vi.waitFor(() => expect(g.shown("retry")).toBe(true));
        expect(g.status()).not.toBe("");
        expect(g.el.textContent).toContain("32");
        expect(g.el.textContent).not.toMatch(/\{\w+\}|eris\.\w+\./);
      } finally {
        g.dispose();
      }
    }
  },
);
