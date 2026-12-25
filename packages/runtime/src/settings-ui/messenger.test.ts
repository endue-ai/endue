// @vitest-environment jsdom
// Settings › Connections › Messenger (ADR 0960): how to make a bot and its token, which leaves the
// page with the call; the QR code of the one-time link until a chat pairs or its time ends; whom it
// is paired with; Disconnect; what went wrong in the person's words; found by its names.
import { BridgeClient, browserStub, type MessengerStatus, StubError } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountMessengerSettings } from "./messenger";
import { findSections } from "./panels";

const QR = {
  size: 21,
  rows: Array.from({ length: 21 }, (_, y) => (y === 0 ? "1".repeat(21) : `${"10".repeat(10)}1`)),
};
const TOKEN = "123456789:AAExampleExampleExampleExampleExamp";
const BOT = { username: "my_eris_bot", name: "Eris" };

function mount(first: Partial<MessengerStatus> = {}, refuses?: string) {
  let status: MessengerStatus = { service: "telegram", state: "off", ...first };
  const pairing = () => ({
    url: `https://t.me/${BOT.username}?start=code`,
    qr: QR,
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
  });
  const set = (next: Partial<MessengerStatus>) => {
    status = { service: "telegram", state: "off", ...next };
    return { status: structuredClone(status) };
  };
  const stub = browserStub({
    "messenger.status": () => {
      if (refuses === "unsupported") throw new StubError("unsupported", "no messenger here");
      return { status: structuredClone(status) };
    },
    "messenger.connect": () => {
      if (refuses) throw new StubError(refuses as "offline", "refused");
      return set({ state: "pairing", bot: BOT, pairing: pairing() });
    },
    "messenger.pair": () => set({ ...status, state: "pairing", pairing: pairing() }),
    "messenger.disconnect": () => set({}),
    "shell.open": () => ({ opened: true }) as const,
  });
  const section = mountMessengerSettings({ bridge: new BridgeClient(stub), language: "en" });
  document.body.append(section.el);
  const q = <T extends HTMLElement>(key: string) =>
    section.el.querySelector<T>(`[data-key="${key}"]`) as T;
  const calls = (method: string) =>
    stub.calls.filter((c) => c.method === method).map((c) => c.params);
  return { section, stub, q, calls, set, text: () => section.el.textContent ?? "" };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("Settings › Messenger", () => {
  it("takes the bot's token once, then shows the code that pairs the chat", async () => {
    const s = mount();
    await s.section.ready;
    s.q("messenger-maker").click();
    await s.section.idle();
    expect(s.calls("shell.open")).toMatchObject([{ target: "https://t.me/BotFather" }]);
    const field = s.q<HTMLInputElement>("messenger-token");
    expect(field.type).toBe("password");
    // Nothing written: nothing is asked.
    s.q("messenger-connect").click();
    await s.section.idle();
    expect(s.calls("messenger.connect")).toEqual([]);
    field.value = ` ${TOKEN}\n`;
    s.q("messenger-connect").click();
    expect(field.value).toBe("");
    await s.section.idle();
    expect(s.calls("messenger.connect")).toEqual([{ token: TOKEN }]);
    expect(s.q("messenger-pairing").querySelector("svg")).not.toBeNull();
    expect(s.text()).toContain("@my_eris_bot");
    expect(s.text()).not.toContain(TOKEN);
    expect(s.q("messenger-pair")).toBeNull();
  });

  it("the chat that pairs shows at once with its name, and Disconnect forgets the bot", async () => {
    const s = mount({ state: "pairing", bot: BOT });
    await s.section.ready;
    expect(s.text()).toContain("No chat is paired yet.");
    s.set({
      state: "on",
      bot: BOT,
      person: { name: "Dana", pairedAt: "2026-12-24T05:00:00Z" },
    });
    s.stub.emit({ event: "messenger.changed", data: { paired: true } });
    await s.section.idle();
    await Promise.resolve();
    expect(s.text()).toContain("Paired with Dana");
    expect(s.q("messenger-pairing")).toBeNull();
    s.q("messenger-pair").click();
    await s.section.idle();
    expect(s.q("messenger-pairing")).not.toBeNull();
    s.q("messenger-disconnect").click();
    await s.section.idle();
    expect(s.q("messenger-token")).not.toBeNull();
    expect(s.text()).not.toContain("Dana");
  });

  it.each([
    ["invalid_value", "Telegram does not accept this token."],
    ["already_exists", "Another program reads this bot's messages."],
    ["offline", "Telegram cannot be reached."],
    ["unsupported", "This desk cannot connect a messenger."],
  ])("%s is said in the person's words", async (code, words) => {
    const s = mount({}, code);
    await s.section.ready;
    if (code !== "unsupported") {
      s.q<HTMLInputElement>("messenger-token").value = TOKEN;
      s.q("messenger-connect").click();
      await s.section.idle();
    }
    expect(s.text()).toContain(words);
  });

  it("says why a paired chat cannot be read, and the code goes when its time ends", async () => {
    const failed = mount({ state: "failed", bot: BOT, problem: "taken" });
    await failed.section.ready;
    expect(failed.text()).toContain("Another program reads this bot's messages.");
    vi.useFakeTimers();
    const s = mount({
      state: "pairing",
      bot: BOT,
      pairing: {
        url: "https://t.me/my_eris_bot?start=x",
        qr: QR,
        expiresAt: new Date(Date.now() + 1000).toISOString(),
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.q("messenger-pairing")).not.toBeNull();
    s.set({ state: "off", bot: BOT });
    await vi.advanceTimersByTimeAsync(1300);
    expect(s.q("messenger-pairing")).toBeNull();
    s.section.dispose();
  });

  it("is found by its names", () => {
    for (const query of ["telegram", "messenger", "메신저", "텔레그램"])
      expect(findSections(query), query).toContain("connections");
  });
});
