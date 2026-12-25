// @vitest-environment jsdom
// "Start as suggested" (ADR 0809): the card after the microphone question shows what this computer
// has and what Eris would switch on, each on until the person turns it off; "Switch nothing on" keeps
// every one off (ADR 0997).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { choiceOf, noneOf, rowsOf, SURVEY, setupCard, sourcesOf, survey } from "../ui/setup.js";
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
    expect(card.element.textContent).toContain("안내가 끝나면 시스템 권한 3개 함께 설정");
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
    // The lists are named by what they hold, not by what Eris would say of them.
    expect(text).toContain("로컬 에이전트 목록");
    expect(text).toContain("켜 둘 기능");
    expect(text).not.toContain("찾았어요");
    expect(text).toContain("Codex");
    expect(text).toContain("작업을 맡길 수 있음");
    expect(text).toContain("매일 아침 08:00 브리핑");
    expect(card.choice()).toEqual({ hey: true, login: true, briefing: true });
  });

  it("draws each thing to switch on as the design system's switch in a setting's row", () => {
    const card = setupCard(FOUND);
    const boxes = [...card.element.querySelectorAll<HTMLInputElement>("[data-setup]")];
    expect(boxes.map((box) => box.dataset.setup)).toEqual(["hey", "login", "briefing"]);
    for (const box of boxes) {
      expect(box.className).toBe("desk-check");
      expect(box.getAttribute("role")).toBe("switch");
      expect(box.checked).toBe(true);
      expect(box.closest("label")?.className).toBe("desk-setting");
    }
    const group = card.element.querySelector('[role="group"]');
    expect(group?.getAttribute("aria-labelledby")).toBe("setup-on");
    expect(card.element.querySelector("#setup-on")?.textContent).toBe("켜 둘 기능");
  });

  it("offers her name only where she may listen", () => {
    expect(rowsOf(FOUND, { hey: false }).switches.map((s) => s.id)).toEqual(["login", "briefing"]);
    const card = setupCard(FOUND, { hey: false });
    expect(card.element.querySelector('[data-setup="hey"]')).toBeNull();
    expect(card.choice()).toEqual({ login: true, briefing: true });
    // Nothing to switch on but the briefing: the card still stands, with that one row.
    const bare = setupCard({ ...FOUND, hey: { can: false }, login: { can: false } }, { hey: true });
    expect(bare.choice()).toEqual({ briefing: true });
  });

  it("Switch nothing on turns every switch off, her name too where no row offered it", () => {
    expect(noneOf({ hey: true, login: true, briefing: true, walk: true, devtools: true })).toEqual({
      hey: false,
      login: false,
      briefing: false,
      walk: false,
      devtools: false,
    });
    expect(noneOf({ login: true, briefing: true })).toEqual({
      hey: false,
      login: false,
      briefing: false,
    });
    expect(noneOf({})).toEqual({ hey: false });
  });

  it("tells when nothing here takes work yet", () => {
    const card = setupCard({ ...FOUND, agents: [] });
    expect(card.element.textContent).toContain("둘 중 하나를 설치하면");
  });

  it("keeps a switch the person turned off, and says so to the start button", () => {
    const all = vi.fn();
    const card = setupCard(FOUND, {}, all);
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

// ADR 0998: what the person let Eris see is their answer to the desk, which is told both ways.
describe("the sources the desk is told", () => {
  it("names the calendar and the mail, each chosen or left out", () => {
    expect(sourcesOf(["calendar"])).toEqual({ calendar: true, mail: false });
    expect(sourcesOf(["mail", "calendar"])).toEqual({ calendar: true, mail: true });
    // "Later", with nothing chosen: both are left out, which is an answer too.
    expect(sourcesOf([])).toEqual({ calendar: false, mail: false });
  });

  it("leaves the folder and anything it does not know to the first run", () => {
    expect(sourcesOf(["folder"])).toEqual({ calendar: false, mail: false });
    expect(sourcesOf(["folder", "mail", "mail", "contacts", ""])).toEqual({
      calendar: false,
      mail: true,
    });
    expect(Object.keys(sourcesOf(["calendar", "folder"]))).toEqual(["calendar", "mail"]);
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

describe("the developer tools (#1845)", () => {
  const EIGHT = [
    ...["Docker", "Database", "Docker Studio", "API Studio"],
    ...["Ports", "Network", "Traffic", "Local models"],
  ];
  const WALK = ["accessibility"];
  const LACKING = { ...FOUND, walk: WALK, devtools: EIGHT };
  const NOTHING = { ...LACKING, agents: [], servers: [] };
  const box = (card: ReturnType<typeof setupCard>, id: string) => {
    const found = card.element.querySelector(`[data-setup="${id}"]`) as HTMLInputElement | null;
    if (!found) throw Error(`no ${id} switch`);
    return found;
  };
  const toggle = (input: HTMLInputElement) => {
    input.checked = !input.checked;
    input.dispatchEvent(new Event("change"));
  };

  it("adds the developer tools after the other switches where the desk lacks them", () => {
    const { switches } = rowsOf(LACKING);
    expect(switches.at(-1)).toEqual({ id: "devtools", on: true, names: EIGHT });
    expect(switches.at(-2)?.id).toBe("walk");
  });

  it("has no developer tools line where the desk lacks none", () => {
    for (const found of [{ ...FOUND, devtools: [] }, FOUND]) {
      expect(rowsOf(found).switches.map((s) => s.id)).not.toContain("devtools");
      const card = setupCard(found);
      expect(card.element.querySelector('[data-setup="devtools"]')).toBeNull();
      expect(card.element.textContent).not.toContain("개발자 도구");
      expect(card.choice()).not.toHaveProperty("devtools");
    }
  });

  it("turns the developer tools on only where something here takes work", () => {
    const on = (found: object) => rowsOf(found).switches.find((s) => s.id === "devtools")?.on;
    expect(on({ ...LACKING, servers: [] })).toBe(true);
    expect(on({ ...LACKING, agents: [] })).toBe(true);
    expect(on(NOTHING)).toBe(false);
    const card = setupCard(NOTHING);
    expect(card.choice()).toMatchObject({ devtools: false });
    toggle(box(card, "devtools"));
    expect(card.choice()).toMatchObject({ devtools: true });
  });

  it("names two apps and counts the rest", () => {
    setWords(catalogWords(read("en")), "en");
    try {
      const words = (names: string[]) =>
        setupCard({ ...FOUND, devtools: names }).element.textContent;
      expect(words(["Docker"])).toContain("Get developer tools (Docker)");
      expect(words(["Docker", "Database"])).toContain("Get developer tools (Docker, Database)");
      expect(words(EIGHT)).toContain("Get developer tools (Docker, Database and 6 more)");
    } finally {
      setWords(catalogWords(read("ko"), read("en")), "ko");
    }
  });

  it("says the start as suggested while every switch is as it began", () => {
    const suggested = vi.fn();
    const card = setupCard(NOTHING, {}, suggested);
    toggle(box(card, "login"));
    expect(suggested).toHaveBeenLastCalledWith(false);
    toggle(box(card, "login"));
    expect(suggested).toHaveBeenLastCalledWith(true);
    toggle(box(card, "devtools"));
    expect(suggested).toHaveBeenLastCalledWith(false);
  });

  it("says it in Korean", () => {
    expect(setupCard(LACKING).element.textContent).toContain(
      "개발자 도구 받기 (Docker, Database 외 6개)",
    );
  });
});
