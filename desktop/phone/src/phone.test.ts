// @vitest-environment jsdom
// Acceptance tests of #1278 (JV-08), the phone page (ADR 0645): a typed line goes sealed and her
// streamed answer shows under it and is read aloud; what waits on the person is listed with the hint
// to answer Eris in words; a phone the desk no longer knows says how to pair again; a clock far off
// the desk's is corrected once. How it pairs is in `pairing.test.ts`. And of
// #1311 (JV-08b, ADR 0646): Eris's questions show at the top, a tier 3 one with its number and the
// hint to type it or say "at the desk"; a line typed while one waits shows the reply; a told line
// shows as hers and is read aloud.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NOW, page } from "./fake-desk";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  // jsdom has no speech: the page builds utterances for the phone's own.
  globalThis.SpeechSynthesisUtterance = class {
    text: string;
    lang = "";
    constructor(text: string) {
      this.text = text;
    }
  } as never;
});
afterEach(() => document.body.replaceChildren());

describe("talking to Eris", () => {
  it("sends a typed line sealed; her streamed answer shows under it and is read aloud", async () => {
    const { shown, root, asked, spoken } = page(() => ({ body: { turn: "t1" } }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    const field = root.querySelector("textarea") as HTMLTextAreaElement;
    field.value = "What's on today?";
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(asked).toEqual([{ path: "/api/say", body: { t: NOW, text: "What's on today?" } }]);
    shown.heard({ type: "turn", seq: 2, turn: "t1", kind: "started" });
    expect(root.querySelector(".desk-star")?.hasAttribute("hidden")).toBe(false);
    shown.heard({ type: "turn", seq: 3, turn: "t1", kind: "delta", text: "Two meetings" });
    shown.heard({ type: "turn", seq: 4, turn: "t1", kind: "delta", text: " and a call." });
    shown.heard({ type: "turn", seq: 5, turn: "t1", kind: "completed" });
    const lines = [...root.querySelectorAll(".phone-thread li")].map((li) => [
      li.getAttribute("data-who"),
      li.textContent,
    ]);
    expect(lines).toEqual([
      ["me", "What's on today?"],
      ["eris", "Two meetings and a call."],
    ]);
    expect(spoken.at(-1)).toBe("Two meetings and a call.");
    expect(root.querySelector(".desk-star")?.hasAttribute("hidden")).toBe(true);
  });

  it("lists what waits on the person, with the hint to answer Eris in words", () => {
    const { shown, root } = page(() => ({ body: {} }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    const callout = root.querySelector(".phone-waiting") as HTMLElement;
    expect(callout.hidden).toBe(true);
    shown.heard({
      type: "waiting",
      seq: 2,
      items: [
        { id: "prompt:1", kind: "prompt", who: "agent:eris", what: "fs:write", target: "~/notes" },
        { id: "held:2", kind: "held", who: "morning", what: "mail.send" },
      ],
    });
    expect(callout.hidden).toBe(false);
    const rows = [...callout.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Eris");
    expect(rows[0]).toContain("fs:write · ~/notes");
    expect(callout.textContent).toContain("Answer Eris in words");
  });

  it("a phone the desk no longer knows forgets its key and says how to pair again", async () => {
    const { shown, root, storage } = page(() => ({ body: {} }), "A".repeat(43));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    (root.querySelector("textarea") as HTMLTextAreaElement).value = "hello";
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(storage.getItem("endue.phone")).toBeNull();
    expect(root.querySelector("form")?.hidden).toBe(true);
    expect(root.querySelector(".desk-empty")?.textContent).toContain("not paired");
  });

  it("a clock far off the desk's is told the desk's time and sent once more", async () => {
    let first = true;
    const { api, asked } = page(() => {
      if (first) {
        first = false;
        return { status: 409, body: { error: "clock", now: NOW + 300_000 } };
      }
      return { body: { turn: "t2" } };
    });
    expect(await api.tell("again")).toEqual({ turn: "t2" });
    expect(asked.map((a) => a.body.t)).toEqual([NOW, NOW + 300_000]);
  });
});

describe("Eris's questions", () => {
  const asks = [
    {
      id: "held:r1",
      line: "The morning routine wants to move a meeting. Go ahead?",
      tier: 2,
    },
    {
      id: "approval:a7",
      line: "I'm about to email the team. It cannot be taken back.",
      tier: 3,
      code: 47,
    },
  ];
  const waiting = [
    { id: "approval:a7", kind: "approval", who: "agent:eris", what: "mail.send" },
    { id: "prompt:9", kind: "prompt", who: "notes", what: "fs:write" },
  ];

  it("show at the top, a tier 3 one with what will happen, its number and the hint", () => {
    const { shown, root } = page(() => ({ body: {} }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting, asks });
    const asked = root.querySelector(".phone-asks") as HTMLElement;
    expect(asked.hidden).toBe(false);
    const order = [...root.children];
    const at = (selector: string) => order.findIndex((child) => child.matches(selector));
    expect(at(".phone-asks")).toBeLessThan(at(".phone-waiting"));
    expect(at(".phone-asks")).toBeLessThan(at(".phone-thread"));
    const rows = [...asked.querySelectorAll("[data-ask]")];
    expect(rows.map((r) => r.getAttribute("data-ask"))).toEqual(["held:r1", "approval:a7"]);
    expect(rows[0]?.textContent).toContain("move a meeting");
    expect(rows[0]?.textContent).toContain("“yes”");
    expect(rows[0]?.querySelector(".desk-kbd")).toBeNull();
    expect(rows[1]?.textContent).toContain("email the team");
    expect(rows[1]?.querySelector(".desk-kbd")?.textContent).toBe("47");
    expect(rows[1]?.textContent).toContain("type 47");
    expect(rows[1]?.textContent).toContain("“at the desk”");
    // What waits is not listed twice.
    const listed = [...root.querySelectorAll("[data-waiting]")];
    expect(listed.map((r) => r.getAttribute("data-waiting"))).toEqual(["prompt:9"]);

    // In the desk's language.
    shown.heard({ type: "hello", seq: 2, lang: "ko", lines: [], waiting, asks });
    const hint = root.querySelector('[data-ask="approval:a7"]')?.textContent ?? "";
    expect(hint).toContain("47");
    expect(hint).toContain("책상에서");

    // An empty list clears them.
    shown.heard({ type: "asks", seq: 3, items: [] });
    expect(asked.hidden).toBe(true);
    expect(root.querySelectorAll("[data-waiting]")).toHaveLength(2);
  });

  it("a line typed while one waits shows the reply and reads it aloud", async () => {
    const { shown, root, spoken, asked } = page(() => ({
      body: { answered: true, reply: "Sent it.", now: NOW },
    }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting, asks });
    (root.querySelector("textarea") as HTMLTextAreaElement).value = "47";
    root.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(asked[0]?.body.text).toBe("47");
    const lines = [...root.querySelectorAll(".phone-thread li")].map((li) => [
      li.getAttribute("data-who"),
      li.textContent,
    ]);
    expect(lines).toEqual([
      ["me", "47"],
      ["eris", "Sent it."],
    ]);
    expect(spoken.at(-1)).toBe("Sent it.");
    expect(root.querySelector(".desk-star")?.hasAttribute("hidden")).toBe(true);
  });

  it("a told line shows as hers and is read aloud", () => {
    const { shown, root, spoken } = page(() => ({ body: {} }));
    shown.heard({ type: "hello", seq: 1, lines: [], waiting: [] });
    shown.heard({ type: "said", seq: 2, text: "Your meeting starts in 10 minutes.", kind: "feed" });
    const last = root.querySelector(".phone-thread li:last-child");
    expect(last?.getAttribute("data-who")).toBe("eris");
    expect(last?.textContent).toBe("Your meeting starts in 10 minutes.");
    expect(spoken.at(-1)).toBe("Your meeting starts in 10 minutes.");
  });
});
