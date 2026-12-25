// @vitest-environment jsdom
// Settings › Eris voice › What Eris needs (#1317, ADR 0643): one row per permission with the
// features that use it and its state on this computer, and Open for one not allowed, which opens
// its page of the system's settings. It reads again when the window comes back to the front.
import type { SystemAccessNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { ACCESS, ACCESS_OPEN } from "../eris/abilities";
import { erisText } from "../eris/copy";
import { Settings } from "../settings";
import { settingsText } from "./copy";
import { mountErisVoiceSettings } from "./eris-voice";

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function mount(needs: SystemAccessNeed[], has = true) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  let answer = needs;
  const run = vi.fn(async (id: string, _args?: unknown) =>
    id === ACCESS ? answer : { opened: true },
  );
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: (id: string) => has && (id === ACCESS || id === ACCESS_OPEN), run } as never,
    language: "en",
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const q = <T extends Element>(key: string) =>
    pane.el.querySelector<T>(`[data-key="${key}"]`) as T | null;
  return { pane, q, run, next: (n: SystemAccessNeed[]) => (answer = n) };
}

const NEEDS: SystemAccessNeed[] = [
  { need: "microphone", state: "granted" },
  { need: "contacts", state: "notAsked" },
  { need: "accessibility", state: "denied" },
  { need: "camera", state: "unsupported" },
  { need: "automation", state: "unknown" },
];

describe("Settings › Eris voice › What Eris needs", () => {
  it("lists each permission with what uses it, its state and Open", async () => {
    const { pane, q, run } = mount(NEEDS);
    await settle();
    const group = pane.el.querySelector('[data-group="eris-needs"]');
    expect(group?.querySelector("h3")?.textContent).toBe(settingsText("en", "erisNeeds"));
    const mic = q<HTMLElement>("eris-need-microphone");
    expect(mic?.textContent).toContain(erisText("en", "need.microphone"));
    expect(mic?.textContent).toContain(erisText("en", "feature.voice"));
    expect(mic?.textContent).toContain(settingsText("en", "erisNeedGranted"));
    expect(q("eris-need-open-microphone"), "granted: nothing to open").toBeNull();

    const ax = q<HTMLElement>("eris-need-accessibility");
    expect(ax?.textContent).toContain(settingsText("en", "erisNeedDenied"));
    expect(ax?.textContent).toContain(erisText("en", "feature.computer"));
    q<HTMLButtonElement>("eris-need-open-accessibility")?.click();
    await settle();
    expect(run).toHaveBeenCalledWith(ACCESS_OPEN, { need: "accessibility" });

    expect(q<HTMLElement>("eris-need-automation")?.textContent).toContain(
      settingsText("en", "erisNeedUnknown"),
    );
    expect(q("eris-need-open-automation")).not.toBeNull();
    // Never asked: Allow asks for it, as the system lists the desk on its page only once asked.
    expect(q<HTMLElement>("eris-need-contacts")?.textContent).toContain(
      settingsText("en", "erisNeedNotAsked"),
    );
    const allow = q<HTMLButtonElement>("eris-need-open-contacts");
    expect(allow?.textContent).toBe(settingsText("en", "erisNeedAsk"));
    allow?.click();
    await settle();
    expect(run).toHaveBeenCalledWith(ACCESS_OPEN, { need: "contacts" });
    const camera = q<HTMLElement>("eris-need-camera");
    expect(camera?.textContent).toContain(settingsText("en", "erisNeedUnsupported"));
    expect(q("eris-need-open-camera")).toBeNull();
  });

  it("reads again when the window is focused", async () => {
    const { q, next } = mount(NEEDS);
    await settle();
    next(NEEDS.map((n) => (n.need === "accessibility" ? { ...n, state: "granted" } : n)));
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(q<HTMLElement>("eris-need-accessibility")?.textContent).toContain(
      settingsText("en", "erisNeedGranted"),
    );
    expect(q("eris-need-open-accessibility")).toBeNull();
  });

  it("is left out where the desk cannot read them", async () => {
    const { pane } = mount(NEEDS, false);
    await settle();
    expect(pane.el.querySelector('[data-group="eris-needs"]')).toBeNull();
  });
});
