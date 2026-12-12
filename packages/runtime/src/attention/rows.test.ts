// @vitest-environment jsdom
// Acceptance tests of #1281, #1283 and #1312: Settings › Eris voice › When she speaks says what she
// does now and where sound goes, has a switch per signal (one this computer cannot tell says so),
// the away time, the choice while sharing and the timing notes with Forget; each writes the desk
// setting the core reads, in all six languages.
import { type AttentionState, type BridgeEvent, LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { attentionText, signalText } from "./copy";
import { attentionRows } from "./rows";
import { AWAY_AFTER, SIGNALS, switchKey, WHILE_SHARING } from "./settings";

const state: AttentionState = {
  active: ["meeting", "typing"],
  unknown: ["speaking"],
  voice: false,
  hud: true,
  listen: true,
  since: "2026-12-12T10:00:00.000Z",
};

describe("Settings › When she speaks", () => {
  it("a switch per signal, the sharing choice and the state now, in six languages", async () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    let listener: ((e: BridgeEvent) => void) | undefined;
    const bridge = {
      call: async () => ({ state }),
      onEvent: (l: (e: BridgeEvent) => void) => {
        listener = l;
        return () => {};
      },
    };
    const rows = attentionRows({ settings, bridge: bridge as never, language: "ko" });
    document.body.replaceChildren(rows.el);
    const q = <T extends Element>(key: string) =>
      rows.el.querySelector<T>(`[data-key="${key}"]`) as T;
    await Promise.resolve();
    await Promise.resolve();
    expect(q("attention-now").textContent).toBe(
      "지금: 조용히 있어요 (회의·통화 중, 연달아 타자 치는 중).",
    );
    const speaking = rows.el.querySelector(`[data-setting="${switchKey("speaking")}"] p`);
    expect(speaking?.textContent).toContain("이 컴퓨터에서는 알 수 없어요.");
    for (const signal of SIGNALS) {
      const toggle = q<HTMLInputElement>(`attention-${signal}`);
      expect(toggle.checked).toBe(true);
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change"));
      expect(settings.get(switchKey(signal))).toBe(false);
    }
    settings.set(switchKey("meeting"), true);
    expect(q<HTMLInputElement>("attention-meeting").checked).toBe(true);
    const sharing = q<HTMLSelectElement>("attention-while-sharing");
    expect(sharing.value).toBe("nothing");
    sharing.value = "hud";
    sharing.dispatchEvent(new Event("change"));
    expect(settings.get(WHILE_SHARING)).toBe("hud");
    listener?.({
      event: "attention.changed",
      data: { state: { ...state, active: [], voice: true } },
    } as BridgeEvent);
    expect(q("attention-now").textContent).toBe("지금: 말해도 돼요.");
    rows.dispose();

    for (const lang of LANGUAGES) {
      for (const signal of SIGNALS) {
        expect(signalText(lang, signal)).not.toBe(`attention.signal.${signal}`);
        if (lang !== "en") expect(signalText(lang, signal)).not.toBe(signalText("en", signal));
      }
      expect(attentionText(lang, "title")).not.toBe("attention.title");
    }
  });

  it("away has its switch and its time", () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    const rows = attentionRows({ settings, language: "ko" });
    document.body.replaceChildren(rows.el);
    const q = <T extends Element>(key: string) =>
      rows.el.querySelector<T>(`[data-key="${key}"]`) as T;
    const away = q<HTMLInputElement>("attention-away");
    expect(away.checked).toBe(true);
    expect(rows.el.querySelector(`[data-setting="${switchKey("away")}"] span`)?.textContent).toBe(
      "자리를 비웠을 때",
    );
    const after = q<HTMLSelectElement>("attention-away-after");
    expect(after.value).toBe("5");
    expect([...after.options].map((o) => o.textContent)).toContain("10분");
    after.value = "15";
    after.dispatchEvent(new Event("change"));
    expect(settings.get(AWAY_AFTER)).toBe(15);
    settings.set(AWAY_AFTER, 2);
    expect(after.value).toBe("2");
    rows.dispose();
  });

  it("where sound goes and the notes", async () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    let notes = 3;
    const calls: string[] = [];
    const bridge = {
      call: async (method: string) => {
        calls.push(method);
        if (method === "attention.get")
          return { state: { ...state, active: [], voice: true, output: "headphones" } };
        if (method === "attention.notes")
          return {
            notes: Array.from({ length: notes }, () => ({ at: "", saidAt: "", signals: [] })),
          };
        const forgotten = notes;
        notes = 0;
        return { forgotten };
      },
      onEvent: () => () => {},
    };
    const rows = attentionRows({ settings, bridge: bridge as never, language: "ko" });
    document.body.replaceChildren(rows.el);
    const q = <T extends Element>(key: string) =>
      rows.el.querySelector<T>(`[data-key="${key}"]`) as T;
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(q("attention-now").textContent).toBe("지금: 말해도 돼요. 소리는 헤드폰으로 나가요.");
    expect(q("attention-notes").textContent).toBe("타이밍 메모 3개");
    q<HTMLButtonElement>("attention-forget").click();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(calls).toContain("attention.forget");
    expect(q("attention-notes").textContent).toBe("타이밍 메모 없음");
    expect(q<HTMLButtonElement>("attention-forget").disabled).toBe(true);
    expect(rows.el.querySelector(`[data-setting="${switchKey("asked")}"] span`)?.textContent).toBe(
      "말하지 말라고 한 때",
    );
    rows.dispose();
  });
});
