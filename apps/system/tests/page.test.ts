// @vitest-environment jsdom
// The System page shows the state and its controls run the same commands, as the person.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONFIRM_MS, createView, label, powerText } from "../ui/view.js";
import { mount } from "./harness";
import { say, sayIn } from "./say";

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

  it("shows the radios, the brightness, do-not-disturb and the awake hold, and runs them", () => {
    const { view, ran, get } = page();
    const state = {
      volume: 35,
      muted: false,
      appearance: "light" as const,
      power: { battery: false },
    };
    view.show(state);
    expect(get("brightness").disabled).toBe(true);
    expect(get("focus").disabled).toBe(true);
    expect(get("awake").textContent).toBe("Sleeps as it is set to.");
    view.show({
      ...state,
      brightness: 40,
      focus: true,
      awake: { reason: "Building", until: "2026-12-11T12:00:00.000Z" },
      wifi: { on: true, network: "Home" },
      bluetooth: {
        on: true,
        devices: [
          { name: "AirPods", connected: true },
          { name: "Pad", connected: false },
        ],
      },
    } as never);
    expect(get("brightness").value).toBe("40");
    expect(get("focus").checked).toBe(true);
    expect(get("awake").textContent).toBe("Kept awake: Building");
    expect(get("allow-sleep").hidden).toBe(false);
    expect(get("wifi-network").textContent).toBe("Home");
    expect(
      [...document.querySelectorAll("#bluetooth-devices li")].map((li) => li.textContent),
    ).toEqual(["AirPods, connected", "Pad"]);
    get("wifi").checked = false;
    get("wifi").dispatchEvent(new Event("change"));
    get("brightness").value = "60";
    get("brightness").dispatchEvent(new Event("change"));
    document.querySelector<HTMLButtonElement>('[data-pane="bluetooth"]')?.click();
    get("keep-awake").click();
    get("allow-sleep").click();
    expect(ran).toEqual([
      ["wifi", { on: false }],
      ["brightness", { level: 60 }],
      ["open-settings", { pane: "bluetooth" }],
      ["keep-awake", { reason: "You asked to keep it awake" }],
      ["allow-sleep", undefined],
    ]);
  });

  it("restart, shut down and log out are a group of their own", () => {
    page();
    const sectionOf = (act: string) =>
      document.querySelector(`[data-act="${act}"]`)?.closest("section");
    const ends = sectionOf("restart");
    expect(ends).toBeTruthy();
    expect(sectionOf("shut-down")).toBe(ends);
    expect(sectionOf("log-out")).toBe(ends);
    for (const act of ["sleep-display", "lock", "sleep", "screenshot"])
      expect(sectionOf(act), act).not.toBe(ends);
    expect(ends?.querySelector("h2")?.textContent).toBe(say("ends.title"));
    expect(ends?.textContent).toContain(say("ends.note"));
  });

  it("the power section is hidden until the power source is read", () => {
    const { view, get } = page();
    const section = get("power").closest("section") as HTMLElement;
    expect(section.hidden).toBe(true);
    view.show({ volume: 10, muted: false, appearance: "light", power: { battery: false } });
    expect(section.hidden).toBe(false);
    view.show({ volume: 10, muted: false, appearance: "light" });
    expect(section.hidden).toBe(true);
  });

  it("a refusal on the page is said in the desk's language; the command keeps the English line", async () => {
    const m = await mount(["volume"]);
    m.host.language("ko");
    await m.host.settle();
    await m.app.page.run("volume", { level: 5 });
    expect(m.said.at(-1)).toBe(sayIn("ko")("error.unsupported"));
    await expect(m.host.invoke("endue.system.volume", { level: 5 })).rejects.toThrow(
      "This computer does not let the desk do that yet.",
    );
  });

  it("says where power comes from", () => {
    expect(powerText({ battery: false }, say)).toBe("On the power adapter.");
    expect(powerText({ battery: false, charge: 80, charging: true }, say)).toBe("Charging: 80%.");
    expect(powerText({ battery: true, charge: 12 }, say)).toBe("On battery: 12%.");
  });
});
