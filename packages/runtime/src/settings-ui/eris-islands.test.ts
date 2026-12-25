// @vitest-environment jsdom
// Settings › Eris voice › Work islands and tidying (ADR 0800, ADR 0802, ADR 0803): each control
// writes the desk's own key and follows a change made elsewhere.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { closingOf, ISLANDS_CLOSING, ISLANDS_ON, islandsOn } from "../islands/settings";
import { Settings } from "../settings";
import { MAKING_ROOM, makingRoomOf, PILING, pilingOf } from "../tidy/settings";
import { mountErisVoiceSettings } from "./eris-voice";

function mount(language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: () => false, run: async () => {} } as never,
    language,
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const group = pane.el.querySelector('[data-group="eris-islands"]');
  const on = pane.el.querySelector<HTMLInputElement>('[data-key="eris-islands-on"]');
  if (!group || !on) throw new Error("no Work islands group");
  return { settings, pane, group, on };
}

describe("Settings › Eris voice › Work islands", () => {
  it("is on by default, and the switch writes its key", () => {
    const { settings, pane, group, on } = mount();
    expect(group.querySelector("h3")?.textContent).toBe("Work islands and tidying");
    expect(on.checked).toBe(true);
    expect(islandsOn(settings)).toBe(true);
    on.checked = false;
    on.dispatchEvent(new Event("change"));
    expect(settings.get(ISLANDS_ON)).toBe(false);
    expect(islandsOn(settings)).toBe(false);
    pane.dispose();
  });

  it("says how she closes the windows her work is done with, and writes the choice (ADR 0802)", () => {
    const { settings, pane, on } = mount("ko");
    const closing = pane.el.querySelector<HTMLSelectElement>('[data-key="eris-islands-closing"]');
    if (!closing) throw new Error("no closing choice");
    expect(closing.value).toBe("tell");
    expect([...closing.options].map((o) => o.textContent)).toEqual([
      "묻고 하기",
      "알리고 하기",
      "조용히 하기",
    ]);
    closing.value = "ask";
    closing.dispatchEvent(new Event("change"));
    expect(settings.get(ISLANDS_CLOSING)).toBe("ask");
    expect(closingOf(settings)).toBe("ask");
    settings.set(ISLANDS_CLOSING, "quiet");
    expect(closing.value).toBe("quiet");
    // With no islands there is nothing of her work to close.
    on.checked = false;
    on.dispatchEvent(new Event("change"));
    expect(closing.disabled).toBe(true);
    pane.dispose();
  });

  it("says what the desk does when a new window covers the one in use", () => {
    const { settings, pane, on } = mount("ko");
    const room = pane.el.querySelector<HTMLSelectElement>('[data-key="eris-islands-room"]');
    if (!room) throw new Error("no making-room choice");
    expect(room.value).toBe("tell");
    expect([...room.options].map((o) => o.textContent)).toEqual([
      "그대로 두기",
      "묻고 하기",
      "알리고 하기",
      "조용히 하기",
    ]);
    room.value = "off";
    room.dispatchEvent(new Event("change"));
    expect(settings.get(MAKING_ROOM)).toBe("off");
    expect(makingRoomOf(settings)).toBe("off");
    settings.set(MAKING_ROOM, "ask");
    expect(room.value).toBe("ask");
    // It is the desk's own tidying: it does not need the islands.
    on.checked = false;
    on.dispatchEvent(new Event("change"));
    expect(room.disabled).toBe(false);
    pane.dispose();
  });

  it("says what the desk does when the windows pile up (ADR 0814)", () => {
    const { settings, pane, on } = mount("ko");
    const pile = pane.el.querySelector<HTMLSelectElement>('[data-key="eris-islands-pile"]');
    if (!pile) throw new Error("no piling choice");
    expect(pile.value).toBe("ask");
    expect([...pile.options].map((o) => o.textContent)).toEqual([
      "그대로 두기",
      "먼저 묻기",
      "나란히 놓고 알려 주기",
    ]);
    pile.value = "tidy";
    pile.dispatchEvent(new Event("change"));
    expect(settings.get(PILING)).toBe("tidy");
    expect(pilingOf(settings)).toBe("tidy");
    settings.set(PILING, "off");
    expect(pile.value).toBe("off");
    on.checked = false;
    on.dispatchEvent(new Event("change"));
    expect(pile.disabled).toBe(false);
    pane.dispose();
  });

  it("follows a change made elsewhere and says it in Korean", () => {
    const { settings, pane, group, on } = mount("ko");
    expect(group.querySelector("h3")?.textContent).toBe("작업 섬과 창 정리");
    settings.set(ISLANDS_ON, false);
    expect(on.checked).toBe(false);
    pane.dispose();
  });
});
