// @vitest-environment jsdom
// "Start as suggested" (ADR 0809): the card under the microphone question shows what this computer
// has and what Eris would switch on, each on until the person turns it off.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { choiceOf, rowsOf, SURVEY, setupCard, survey } from "../ui/setup.js";
import { catalogWords, setWords } from "../ui/words.js";

// Under jsdom a module's URL is not a file's: read the catalogs by their paths.
const read = (lang: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${lang}.json`), "utf8")) as Record<
    string,
    string
  >;
setWords(catalogWords(read("ko"), read("en")), "ko");

const FOUND = {
  agents: ["codex", "claude"],
  servers: ["Ollama"],
  hey: { can: true, on: false },
  login: { can: true, on: false },
  briefing: { on: true, at: "08:00" },
  access: [],
};

describe("the card's rows", () => {
  it("names each program that takes work and each server, then the switches the desk can turn", () => {
    expect(rowsOf(FOUND)).toEqual({
      found: [
        { name: "Codex", what: "agent" },
        { name: "Claude Code", what: "agent" },
        { name: "Ollama", what: "server" },
      ],
      agents: 2,
      switches: [
        { id: "hey", on: true },
        { id: "login", on: true },
        { id: "briefing", on: true, at: "08:00" },
      ],
    });
  });

  it("leaves out what this desk cannot switch", () => {
    const rows = rowsOf({
      ...FOUND,
      agents: [],
      servers: [],
      hey: { can: false },
      login: { can: false },
    });
    expect(rows.found).toEqual([]);
    expect(rows.switches.map((s) => s.id)).toEqual(["briefing"]);
  });

  it("offers the walk through the system's permissions where some are not allowed yet", () => {
    const rows = rowsOf({ ...FOUND, walk: ["accessibility", "screenRecording", "calendar"] });
    expect(rows.switches.at(-1)).toEqual({ id: "walk", on: true, n: 3 });
    const card = setupCard({ ...FOUND, walk: ["accessibility", "screenRecording", "calendar"] });
    expect(card.element.textContent).toContain("끝나면 이 컴퓨터 권한 3개 같이 켜기");
    expect(card.choice()).toEqual({ hey: true, login: true, briefing: true, walk: true });
  });

  it("makes a choice of every switch, on or off", () => {
    expect(
      choiceOf([
        { id: "hey", on: true },
        { id: "login", on: false },
      ]),
    ).toEqual({
      hey: true,
      login: false,
    });
  });
});

describe("the card", () => {
  it("says what is here and starts with every switch on", () => {
    const card = setupCard(FOUND);
    const text = card.element.textContent ?? "";
    expect(text).toContain("찾았어요");
    expect(text).toContain("Codex");
    expect(text).toContain("아침 08:00 브리핑");
    expect(card.choice()).toEqual({ hey: true, login: true, briefing: true });
  });

  it("tells when nothing here takes work yet", () => {
    const card = setupCard({ ...FOUND, agents: [] });
    expect(card.element.textContent).toContain("둘 중 하나를 설치하면");
  });

  it("keeps a switch the person turned off, and says so to the start button", () => {
    const all = vi.fn();
    const card = setupCard(FOUND, all);
    const box = card.element.querySelector('[data-setup="login"]') as HTMLInputElement | null;
    if (!box) throw Error("no login switch");
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    expect(all).toHaveBeenLastCalledWith(false);
    expect(card.choice()).toEqual({ hey: true, login: false, briefing: true });
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    expect(all).toHaveBeenLastCalledWith(true);
  });
});

describe("the survey", () => {
  it("is what the desk answers, or null where it answers none", async () => {
    const run = vi.fn(async () => FOUND);
    expect(await survey({ run })).toBe(FOUND);
    expect(run).toHaveBeenCalledWith(SURVEY);
    const wait = vi.fn(async () => {});
    const never = vi.fn(async () => Promise.reject(Error("not_found")));
    expect(await survey({ run: never }, wait)).toBeNull();
    expect(never).toHaveBeenCalledTimes(3);
    expect(await survey({ run: async () => undefined }, wait)).toBeNull();
  });

  it("asks again a moment later while the desk's commands are still coming", async () => {
    let tries = 0;
    const run = vi.fn(async () => {
      tries += 1;
      if (tries < 2) throw Error("not_found");
      return FOUND;
    });
    expect(await survey({ run }, async () => {})).toBe(FOUND);
  });
});
