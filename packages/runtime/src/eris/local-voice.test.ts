// @vitest-environment jsdom

import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { voiceSettings } from "../settings-ui/eris-voice-row";
import { erisText } from "./copy";
import {
  type ErisVoiceHost,
  hasLocalVoice,
  offerVoice,
  replyVoice,
  type VoiceStatus,
  warmVoice,
} from "./local-voice";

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
  size: 2_500_000_000,
  received: 0,
};
const host = (status: VoiceStatus = initial) =>
  ({
    status: vi.fn(async () => status),
    choose: vi.fn(async (_version: string, change: Partial<VoiceStatus>) => ({
      ...status,
      ...change,
    })),
    later: vi.fn(async () => ({ ...status, ask: false })),
    retry: vi.fn(async () => ({ ...status, phase: "downloading" as const })),
    speak: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })),
  }) satisfies ErisVoiceHost;
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** The open question, its answer by its words, and what it says. */
async function question(voice: ErisVoiceHost, lang: Language = "en") {
  const gone = new AbortController();
  const closed = offerVoice(voice, document.body, lang, gone.signal);
  await vi.waitFor(() => expect(document.querySelector("dialog[open]")).toBeTruthy());
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  const press = async (label: string) => {
    const button = [...dialog.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!button) throw Error(`no ${label} in ${dialog.textContent}`);
    button.click();
    await closed;
  };
  return { dialog, gone, closed, press };
}

it("says what is downloaded and from where, and a yes names the version it showed", async () => {
  const voice = host();
  const { dialog, press } = await question(voice);
  expect(dialog.textContent).toContain("2.5 GB from Hugging Face");
  expect(voice.choose).not.toHaveBeenCalled();
  await press("Download");
  expect(voice.choose).toHaveBeenCalledWith("first", { local: true });
  expect(voice.later).not.toHaveBeenCalled();
});

it("not now, like closing the question, saves no choice and leaves it for the next run", async () => {
  const voice = host();
  const asked = await question(voice, "ko");
  await asked.press("나중에");
  const closed = await question(voice);
  closed.dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  await closed.closed;
  expect(voice.later).toHaveBeenCalledTimes(2);
  expect(voice.choose).not.toHaveBeenCalled();
});

it("never ask leaves the voice as it is", async () => {
  const voice = host();
  const { press } = await question(voice);
  await press("Never ask about new voice models");
  expect(voice.choose).toHaveBeenCalledWith("first", { neverAsk: true });
});

it("asks to use a model that is here already, not to download it", async () => {
  const voice = host({ ...initial, phase: "ready", received: initial.size });
  const { dialog, press } = await question(voice);
  expect(dialog.textContent).not.toContain("Hugging Face");
  await press("Use local Qwen3-TTS");
  expect(voice.choose).toHaveBeenCalledWith("first", { local: true });
});

it("asks one question at a time, none when the host has none, and none once the desk is gone", async () => {
  const voice = host();
  const first = await question(voice);
  await offerVoice(voice, document.body, "en", first.gone.signal);
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  first.gone.abort();
  await first.closed;
  expect(document.querySelector("dialog")).toBeNull();
  expect(voice.choose).not.toHaveBeenCalled();
  expect(voice.later).not.toHaveBeenCalled();
  voice.status.mockResolvedValue({ ...initial, neverAsk: true, ask: false });
  await offerVoice(voice, document.body, "en", new AbortController().signal);
  expect(document.querySelector("dialog")).toBeNull();
});

it("Settings shows how much of a download has come, and stops it", async () => {
  const half = { phase: "downloading" as const, local: true, ask: false, received: 1_250_000_000 };
  const voice = host({ ...initial, ...half });
  voice.choose.mockResolvedValue({ ...initial, ask: false, received: half.received });
  const row = voiceSettings(voice, "en");
  const button = (label: string) =>
    [...row.el.querySelectorAll("button")].find((b) => b.textContent === label);
  const amount = () => row.el.querySelector<HTMLElement>("[data-key=eris-voice-amount]");
  try {
    await vi.waitFor(() => expect(button("Stop download")?.hidden).toBe(false));
    expect(amount()?.hidden).toBe(false);
    expect(amount()?.textContent).toBe("1.3 GB of 2.5 GB");
    expect(button("Download")?.hidden).toBe(true);
    button("Stop download")?.click();
    await vi.waitFor(() => expect(row.el.textContent).toContain("not downloaded"));
    expect(voice.choose).toHaveBeenCalledWith("first", { local: false });
    expect(button("Stop download")?.hidden).toBe(true);
    expect(amount()?.hidden).toBe(true);
    expect(row.el.querySelector("select")?.value).toBe("system");
  } finally {
    row.dispose();
  }
});

it("Settings goes on with a download the desk's end cut short", async () => {
  const voice = host({ ...initial, ask: false, local: true, received: 1 });
  const row = voiceSettings(voice, "en");
  const download = [...row.el.querySelectorAll("button")].find((b) => b.textContent === "Download");
  try {
    await vi.waitFor(() => expect(download?.hidden).toBe(false));
    download?.click();
    expect(voice.retry).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(row.el.textContent).toContain("Downloading the local voice."));
  } finally {
    row.dispose();
  }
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

it("the local voice is offered and warmed only where it has the language (ADR 0493)", async () => {
  expect(LANGUAGES.filter(hasLocalVoice)).toEqual(["en", "ko"]);
  for (const lang of ["ja", "zh", "fr", "de"] as const) {
    const voice = { ...host(), warm: vi.fn() };
    await offerVoice(voice, document.body, lang, new AbortController().signal);
    warmVoice(voice, lang);
    expect(voice.status).not.toHaveBeenCalled();
    expect(voice.warm).not.toHaveBeenCalled();
    expect(document.querySelector("dialog")).toBeNull();
  }
  const voice = { ...host(), warm: vi.fn() };
  warmVoice(voice, "ko");
  expect(voice.warm).toHaveBeenCalledTimes(1);
  const asked = await question(voice, "ko");
  await asked.press("나중에");
});

it("a reply in a language the local voice lacks still goes to the host, which speaks it", () => {
  const voice = host();
  const say = replyVoice(voice);
  for (const lang of LANGUAGES) say("…", lang);
  expect(voice.speak.mock.calls.map((call) => (call as unknown[])[1])).toEqual([...LANGUAGES]);
});

it("says a fixed line from its recording, in her voice, before any synthesis (ADR 0697)", async () => {
  const voice = { ...host(), recording: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })) };
  const refused = erisText("ko", "talk.refused");
  await replyVoice(voice)(refused, "ko")?.done;
  expect(voice.recording).toHaveBeenCalledWith("ko-eris-talk-refused");
  expect(voice.speak).not.toHaveBeenCalled();
  // Any other line, and a language with no clips, is synthesised as before.
  await replyVoice(voice)("안녕", "ko")?.done;
  await replyVoice(voice)(erisText("ja", "talk.refused"), "ja")?.done;
  expect(voice.recording).toHaveBeenCalledTimes(1);
  expect(voice.speak).toHaveBeenCalledTimes(2);
});

it("a missing recording falls back to the host's voice", async () => {
  const voice = {
    ...host(),
    recording: vi.fn(() => ({ done: Promise.reject(Error("missing")), stop: vi.fn() })),
  };
  await replyVoice(voice)(erisText("en", "talk.nothing"), "en")?.done;
  expect(voice.speak).toHaveBeenCalledWith(erisText("en", "talk.nothing"), "en");
});

it("plays no clip once the person picked another voice for her (ADR 0618)", async () => {
  const voice = {
    ...host({ ...initial, voice: "sohee" }),
    recording: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })),
  };
  await replyVoice(voice)(erisText("ko", "talk.refused"), "ko")?.done;
  expect(voice.recording).not.toHaveBeenCalled();
  expect(voice.speak).toHaveBeenCalledWith(erisText("ko", "talk.refused"), "ko");
});

it("a voice standing in for endue AI's says every line in it, and plays no clip of hers (ADR 0772)", async () => {
  const voice = {
    ...host(),
    recording: vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() })),
  };
  const refused = erisText("ko", "talk.refused");
  await replyVoice(voice, "sohee")(refused, "ko")?.done;
  expect(voice.recording).not.toHaveBeenCalled();
  expect(voice.speak).toHaveBeenCalledWith(refused, "ko", "sohee");
  // In the voice her clips are in, a fixed line still plays its clip.
  await replyVoice(voice, "aiden")(refused, "ko")?.done;
  expect(voice.recording).toHaveBeenCalledTimes(1);
});
