// @vitest-environment jsdom
// The banner's page (ui/banner.html) as the desk shows it over every app: hidden until an agent
// acts, then who and what with Stop, which goes back to the desk as `?stop`; Resume after a stop.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountBanner, wordsOf } from "../ui/banner.js";
import { catalogs, say, sayIn } from "./say";

const words = (language = "en" as Parameters<typeof sayIn>[0]) => {
  let current = sayIn(language);
  return {
    t: (id: string, params?: Record<string, string | number>) => current(id, params),
    load: async (next: string) => {
      current = sayIn(next as never);
    },
  };
};

const html = readFileSync(join(import.meta.dirname, "../ui/banner.html"), "utf8");

describe("banner.html", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("is hidden until an agent acts, then names her and what she does", () => {
    const banner = mountBanner(document, () => {}, words());
    const root = document.getElementById("banner") as HTMLElement;
    expect(root.hidden).toBe(true);
    banner.show({
      state: "acting",
      caller: "endue.computer",
      agent: "eris",
      action: "type",
      app: "Notes",
    });
    expect(root.hidden).toBe(false);
    expect(document.getElementById("banner-title")?.textContent).toBe(
      say("banner.using", { who: "Eris" }),
    );
    expect(document.getElementById("banner-detail")?.textContent).toBe(
      say("banner.actingIn", { what: "type", app: "Notes" }),
    );
    expect(document.getElementById("banner-key")?.textContent).toBe(say("banner.hold"));
  });

  it("stops through the desk, and resumes after a stop", () => {
    const went: string[] = [];
    const banner = mountBanner(document, (to) => went.push(to), words());
    banner.show({ state: "acting", caller: "endue.computer", agent: "eris" });
    const button = document.getElementById("banner-stop") as HTMLButtonElement;
    button.click();
    expect(went).toEqual(["?stop"]);
    banner.show({ state: "stopped", caller: "core" });
    expect(button.textContent).toBe(say("resume"));
    button.click();
    expect(went).toEqual(["?stop", "?resume"]);
    const chord = "Ctrl+Alt+Cmd+Period";
    banner.key(chord);
    const key = document.getElementById("banner-key");
    expect(key?.textContent).toBe(say("banner.key", { key: chord }));
    banner.key("");
    expect(key?.textContent).toBe(say("banner.hold"));
  });

  it("says Done while Eris watches the person, which goes back to the desk as ?done", () => {
    const went: string[] = [];
    const banner = mountBanner(document, (to) => went.push(to), words());
    banner.show({ state: "watching", caller: "desk", agent: "eris" });
    const button = document.getElementById("banner-stop") as HTMLButtonElement;
    expect(document.getElementById("banner-title")?.textContent).toBe(say("banner.watching"));
    expect(button.textContent).toBe(say("banner.done"));
    expect(document.getElementById("banner-key")?.hidden).toBe(true);
    button.click();
    expect(went).toEqual(["?done"]);
    banner.show({ state: "watched", caller: "core", agent: "eris" });
    expect((document.getElementById("banner") as HTMLElement).hidden).toBe(true);
  });

  it("reads its words in the language the desk names, with their plurals", async () => {
    vi.stubGlobal("fetch", async (url: string) => ({
      json: async () => catalogs[/(\w+)\.json$/.exec(url)?.[1] as never],
    }));
    const { t, load } = await wordsOf({ search: "?lang=de" }).finally(() => vi.unstubAllGlobals());
    const de = sayIn("de");
    expect(t("banner.key", { key: "Esc" })).toBe(de("banner.key", { key: "Esc" }));
    for (const count of [1, 3])
      expect(t("act.scrollDown", { count })).toBe(de("act.scrollDown", { count }));
    await load("en");
    expect(t("act.scrollDown", { count: 1 })).toBe(say("act.scrollDown", { count: 1 }));
  });

  it("speaks the language it is given, and again when it changes", async () => {
    const banner = mountBanner(document, () => {}, words("ko"));
    const act = {
      state: "acting",
      caller: "endue.computer",
      agent: "eris",
      action: "type",
      app: "Notes",
    };
    banner.show(act);
    expect(document.getElementById("banner-title")?.textContent).toBe(
      sayIn("ko")("banner.using", { who: "Eris" }),
    );
    expect(document.title).toBe(sayIn("ko")("banner.window"));
    await banner.language("de");
    expect(document.getElementById("banner-title")?.textContent).toBe(
      sayIn("de")("banner.using", { who: "Eris" }),
    );
    expect(document.getElementById("banner-detail")?.textContent).toBe(
      sayIn("de")("banner.actingIn", { what: "type", app: "Notes" }),
    );
    expect(document.getElementById("banner-key")?.textContent).toBe(sayIn("de")("banner.hold"));
    banner.show({ state: "stopped", caller: "core" });
    await banner.language("fr");
    expect(document.getElementById("banner-stop")?.textContent).toBe(sayIn("fr")("resume"));
    expect(document.getElementById("banner-title")?.textContent).toBe(
      sayIn("fr")("banner.stopped"),
    );
  });
});
