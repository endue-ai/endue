// @vitest-environment jsdom
// The System page shows the state and its controls run the same commands, as the person.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONFIRM_MS, createView, label, powerText } from "../ui/view.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

function page() {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const ran: Array<[string, unknown]> = [];
  label(document, say);
  const view = createView(document, (name, args) => void ran.push([name, args]), say);
  return { view, ran, get: (id: string) => document.getElementById(id) as HTMLInputElement };
}

afterEach(() => vi.useRealTimers());

describe("the System page", () => {
  it("shows the volume, the mute, the appearance and the power", () => {
    const { view, get } = page();
    view.show({
      volume: 35,
      muted: true,
      appearance: "dark",
      power: { battery: true, charge: 64, charging: false, minutesLeft: 190 },
    });
    expect(get("volume").value).toBe("35");
    expect(get("volume-value").textContent).toBe("35");
    expect(get("muted").checked).toBe(true);
    expect(get("dark").getAttribute("aria-pressed")).toBe("true");
    expect(get("light").getAttribute("aria-pressed")).toBe("false");
    expect(get("power").textContent).toBe("On battery: 64%, about 190 minutes left.");
    expect(document.title).toBe("System");
  });

  it("runs the commands its controls stand for", () => {
    const { ran, get } = page();
    get("volume").value = "20";
    get("volume").dispatchEvent(new Event("change"));
    get("muted").checked = true;
    get("muted").dispatchEvent(new Event("change"));
    get("dark").click();
    document.querySelector<HTMLButtonElement>('[data-act="lock"]')?.click();
    expect(ran).toEqual([
      ["volume", { level: 20 }],
      ["mute", { muted: true }],
      ["appearance", { appearance: "dark" }],
      ["lock", undefined],
    ]);
  });

  it("restart asks once more on its button before it runs", () => {
    vi.useFakeTimers();
    const { ran } = page();
    const restart = document.querySelector<HTMLButtonElement>('[data-act="restart"]');
    restart?.click();
    expect(ran).toEqual([]);
    expect(restart?.textContent).toBe("Press again to Restart");
    vi.advanceTimersByTime(CONFIRM_MS + 1);
    expect(restart?.textContent).toBe("Restart");
    restart?.click();
    restart?.click();
    expect(ran).toEqual([["restart", undefined]]);
  });

  it("says where power comes from", () => {
    expect(powerText({ battery: false }, say)).toBe("On the power adapter.");
    expect(powerText({ battery: false, charge: 80, charging: true }, say)).toBe("Charging: 80%.");
    expect(powerText({ battery: true, charge: 12 }, say)).toBe("On battery: 12%.");
  });
});
