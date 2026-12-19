// @vitest-environment jsdom
// Settings › Eris voice › What was on screen (ADR 0834, #1737): off by default with a plain word of
// what is kept, the switch and the apps kept out, how much is kept, and both forgets.
import type { SeenStatusResult } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { FORGET, STATUS } from "../seen/mount";
import { SEEN_SETTING, SEEN_SKIP } from "../seen/settings";
import { Settings } from "../settings";
import { keptText, mountSeenSettings } from "./eris-seen";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function desk(status: SeenStatusResult | null) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  let now = status;
  const run = vi.fn(async (id: string, args?: unknown) => {
    if (id === STATUS) {
      if (!now) throw new Error("unsupported");
      return now;
    }
    if (id === FORGET && now) {
      now = (args as { all?: boolean }).all ? { ...now, kept: 0 } : { ...now, kept: now.kept - 1 };
      return { forgotten: 1, said: "" };
    }
    return undefined;
  });
  const group = mountSeenSettings(settings, { has: () => true, run }, "en");
  document.body.replaceChildren(group.el);
  const q = <T extends Element>(selector: string) => group.el.querySelector<T>(selector) as T;
  return { settings, run, group, q };
}

const KEPT: SeenStatusResult = {
  on: true,
  kept: 3,
  oldest: "2026-12-18T09:00:00.000Z",
  newest: "2026-12-19T10:00:00.000Z",
  bytes: 8192,
  days: 7,
};

describe("what was on screen, in Settings", () => {
  it("is off until the person turns it on, and says plainly what is kept", async () => {
    const d = desk({ ...KEPT, on: false, kept: 0 });
    await flush();
    const toggle = d.q<HTMLInputElement>('[data-key="eris-seen"]');
    expect(toggle.checked).toBe(false);
    expect(d.settings.get(SEEN_SETTING)).toBe(false);
    const said = d.group.el.textContent ?? "";
    for (const words of ["never pictures", "7 days", "on this computer only", "banking apps"])
      expect(said).toContain(words);
    expect(said).toContain("private browser windows");
    expect(d.q('[data-role="kept"]').textContent).toBe("Nothing kept");
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));
    expect(d.settings.get(SEEN_SETTING)).toBe(true);
    // A change elsewhere ("stop remembering") shows at once.
    d.settings.set(SEEN_SETTING, false);
    expect(toggle.checked).toBe(false);
  });

  it("keeps the person's list of apps, trimmed", () => {
    const d = desk(KEPT);
    const skip = d.q<HTMLInputElement>('[data-key="eris-seen-skip"]');
    skip.value = " com.example.Bank ,, Notes ";
    skip.dispatchEvent(new Event("change"));
    expect(d.settings.get(SEEN_SKIP)).toBe("com.example.Bank, Notes");
  });

  it("forgets the last ten minutes at once, and everything when asked twice", async () => {
    const d = desk(KEPT);
    await flush();
    expect(d.q('[data-role="kept"]').textContent).toMatch(/^3 moments kept · since /);
    d.q<HTMLButtonElement>('[data-role="forget-recent"]').click();
    await flush();
    expect(d.run).toHaveBeenCalledWith(FORGET, { minutes: 10 });
    expect(d.q('[data-role="kept"]').textContent).toMatch(/^2 moments kept/);
    const all = d.q<HTMLButtonElement>('[data-role="forget-all"]');
    all.click();
    expect(d.run).not.toHaveBeenCalledWith(FORGET, { all: true });
    expect(all.textContent).toBe("Forget it all");
    all.click();
    await flush();
    expect(d.run).toHaveBeenCalledWith(FORGET, { all: true });
    expect(d.q('[data-role="kept"]').textContent).toBe("Nothing kept");
  });

  it("says when this computer cannot keep it", () => {
    expect(keptText("en", null)).toBe("This computer cannot keep what is on screen.");
    expect(keptText("ko", { ...KEPT, oldest: undefined })).toBe("3개 보관 중");
  });
});
