// @vitest-environment jsdom
// Acceptance tests of #1292 (JV-09b): Settings › Eris voice lists the voices the local voice offers,
// each with its own sample; choosing one keeps it through the host, and a sample plays in the desk's
// language (Korean or English) with that voice once the local voice is ready (ADR 0618).
import { afterEach, expect, it, vi } from "vitest";
import type { ErisVoiceHost, VoiceStatus } from "../eris/local-voice";
import { voiceSettings } from "./eris-voice-row";

const VOICES = [
  "aiden",
  "ryan",
  "sohee",
  "vivian",
  "serena",
  "uncle_fu",
  "dylan",
  "eric",
  "ono_anna",
];
const READY: VoiceStatus = {
  version: "v1",
  ask: false,
  local: true,
  neverAsk: false,
  phase: "ready",
  size: 1,
  received: 1,
  voice: "aiden",
  voices: VOICES,
};

function host(status: VoiceStatus) {
  let current = status;
  return {
    status: vi.fn(async () => current),
    choose: vi.fn(async () => current),
    later: vi.fn(async () => current),
    retry: vi.fn(async () => current),
    pick: vi.fn(async (voice: string) => {
      current = { ...current, voice };
      return current;
    }),
    speak: vi.fn((_text: string, _lang: string, _voice?: string) => ({
      done: Promise.resolve(),
      stop: vi.fn(),
    })),
  } satisfies ErisVoiceHost;
}

afterEach(() => document.body.replaceChildren());

function mount(voice: ReturnType<typeof host>, language: "ko" | "en" | "ja" = "ko") {
  const group = voiceSettings(voice, language);
  document.body.append(group.el);
  const rows = () => [...group.el.querySelectorAll<HTMLElement>("[data-voice]")];
  const radio = (name: string) =>
    group.el.querySelector<HTMLInputElement>(`[data-voice="${name}"] input[type="radio"]`);
  const listen = (name: string) =>
    group.el.querySelector<HTMLButtonElement>(`[data-voice="${name}"] button`);
  return { group, rows, radio, listen };
}

it("her voice: a row per voice, each with a sample", async () => {
  const voice = host(READY);
  const { group, rows, radio, listen } = mount(voice);
  await vi.waitFor(() => expect(rows()).toHaveLength(VOICES.length));
  expect(rows().map((row) => row.dataset.voice)).toEqual(VOICES);
  expect(radio("aiden")?.checked).toBe(true);
  const sohee = rows()[2]?.textContent ?? "";
  expect(sohee).toContain("Sohee");
  expect(sohee).toContain("한국어");
  expect(rows()[5]?.textContent).toContain("Uncle Fu");

  radio("sohee")?.click();
  await vi.waitFor(() => expect(voice.pick).toHaveBeenCalledWith("sohee"));
  await vi.waitFor(() => expect(radio("sohee")?.checked).toBe(true));

  expect(listen("ryan")?.disabled).toBe(false);
  listen("ryan")?.click();
  expect(voice.speak).toHaveBeenCalledWith(expect.stringContaining("Eris"), "ko", "ryan");
  expect(voice.pick).toHaveBeenCalledTimes(1);
  group.dispose();
});

it("a sample waits for the local voice, and speaks English on desks it has no voice for", async () => {
  const idle = host({ ...READY, phase: "idle", local: false });
  const waiting = mount(idle, "en");
  await vi.waitFor(() => expect(waiting.rows()).toHaveLength(VOICES.length));
  expect(waiting.listen("aiden")?.disabled).toBe(true);
  expect(waiting.group.el.textContent).toContain("once the local voice is ready");
  waiting.group.dispose();
  document.body.replaceChildren();

  const japanese = host(READY);
  const ja = mount(japanese, "ja");
  await vi.waitFor(() => expect(ja.rows()).toHaveLength(VOICES.length));
  ja.listen("ono_anna")?.click();
  expect(japanese.speak).toHaveBeenCalledWith(expect.stringContaining("Eris"), "en", "ono_anna");
  ja.group.dispose();
});

it("describes every preset in the desk's language", async () => {
  const voice = host(READY);
  const { group, rows } = mount(voice);
  await vi.waitFor(() => expect(rows()).toHaveLength(VOICES.length));
  for (const row of rows()) expect(row.textContent).not.toContain("voice.preset");
  expect(rows()[5]?.textContent).toContain("연륜 있고 부드러운 남성 목소리");
  expect(rows()[8]?.textContent).toContain("장난스러운 여성 목소리");
  group.dispose();
});

it("a host that offers no voices shows no list", async () => {
  const { voices: _, voice: __, ...older } = READY;
  const voice = host(older);
  const { group, rows } = mount(voice);
  await vi.waitFor(() => expect(voice.status).toHaveBeenCalled());
  await Promise.resolve();
  expect(rows()).toHaveLength(0);
  group.dispose();
});
