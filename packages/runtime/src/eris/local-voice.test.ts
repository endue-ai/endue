// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { voiceSettings } from "../settings-ui/eris-voice-row";
import { type ErisVoiceHost, offerVoice, replyVoice, type VoiceStatus } from "./local-voice";

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function") return;
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  return () => {
    Reflect.deleteProperty(proto, "showModal");
    Reflect.deleteProperty(proto, "close");
  };
});

const initial: VoiceStatus = {
  version: "first",
  ask: true,
  local: false,
  neverAsk: false,
  phase: "idle",
};
const host = (status: VoiceStatus = initial) =>
  ({
    status: vi.fn(async () => status),
    choose: vi.fn(async (_version: string, change: Partial<VoiceStatus>) => ({
      ...status,
      ...change,
    })),
    retry: vi.fn(async () => ({ ...status, phase: "downloading" as const })),
    speak: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })),
  }) satisfies ErisVoiceHost;
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("a cancelled microphone request does not save a model decision", async () => {
  const voice = host();
  const turn = new AbortController();
  const prompt = offerVoice(voice, document.body, "ko", turn.signal);
  await vi.waitFor(() => expect(document.querySelector("dialog[open]")).toBeTruthy());
  turn.abort();
  await prompt;
  expect(voice.choose).not.toHaveBeenCalled();
  expect(document.querySelector("dialog")).toBeNull();
});

it("saves the selected model version and bypasses the prompt when the host declines to ask", async () => {
  const voice = host();
  const turn = new AbortController();
  const prompt = offerVoice(voice, document.body, "en", turn.signal);
  await vi.waitFor(() => expect(document.querySelector("dialog[open]")).toBeTruthy());
  document.querySelector<HTMLButtonElement>(".btn-primary")?.click();
  await prompt;
  expect(voice.choose).toHaveBeenCalledWith("first", { local: true });
  voice.status.mockResolvedValue({ ...initial, neverAsk: true, ask: false });
  await offerVoice(voice, document.body, "en", turn.signal);
  expect(document.querySelector("dialog")).toBeNull();
});

it("Settings retries a failed download and permits a manual choice with questions suppressed", async () => {
  const voice = host({ ...initial, ask: false, neverAsk: true, phase: "error" });
  const row = voiceSettings(voice, "ko");
  try {
    await vi.waitFor(() => expect(row.el.querySelector("select")?.disabled).toBe(false));
    row.el.querySelector("button")?.click();
    await vi.waitFor(() => expect(row.el.textContent).toContain("다운로드하는 중"));
    const select = row.el.querySelector("select");
    if (!select) throw Error("missing selector");
    select.value = "local";
    select.dispatchEvent(new Event("change"));
    expect(voice.choose).toHaveBeenCalledWith("first", { local: true });
    expect(row.el.querySelector("input")?.checked).toBe(true);
  } finally {
    row.dispose();
  }
});

it("stopping an utterance during native failure does not restart it in Web Speech", async () => {
  const voice = host();
  const stop = vi.fn();
  let fail = () => {};
  voice.speak.mockReturnValue({
    stop,
    done: new Promise((_, reject) => {
      fail = () => reject(Error("closed"));
    }),
  });
  const speech = replyVoice(voice)("안녕", "ko");
  speech?.stop();
  fail();
  await speech?.done;
  expect(stop).toHaveBeenCalledOnce();
});
