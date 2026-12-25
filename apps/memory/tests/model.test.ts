import { describe, expect, it } from "vitest";
import { emptyText, forgetAllQuestion, forgotText, keptBy, LONG, rows } from "../ui/model.js";
import { english } from "./english";
import { longEpisode } from "./fixtures";

describe("the inspector's words", () => {
  it("names who kept an entry in words, never by an app id", () => {
    expect(keptBy("person", english)).toBe("Kept by you");
    expect(keptBy("endue.memory", english)).toBe("Kept by you");
    expect(keptBy("eris", english)).toBe("Kept by Eris");
    expect(keptBy("agent:ag_01", english)).toBe("Kept by agent ag_01");
    expect(keptBy("endue.notes", english)).toBe("Kept by the Notes app");
    expect(keptBy("acme.daily-notes", english)).toBe("Kept by the Daily notes app");
  });

  it("keeps a search's snippet on its row and leaves the text as it was written", () => {
    const fact = {
      kind: "fact",
      id: "fact_1",
      text: "<b>bold</b>",
      by: "person",
      at: "2026-11-05T00:00:00Z",
    } as const;
    expect(rows([fact], english, new Map([["fact_1", "[bold]"]]))).toEqual([
      expect.objectContaining({ id: "fact_1", text: "<b>bold</b>", snippet: "[bold]", tags: [] }),
    ]);
  });

  it("tells what the desk did with no model from what she worked on", () => {
    const turn = {
      kind: "episode",
      id: "ep_1",
      asked: "소리 꺼 줘",
      answered: "소리를 껐어요.",
      at: "2026-11-05T00:00:00Z",
      by: "eris",
      steps: [{ command: "endue.system.mute", ok: true }],
    } as const;
    const metas = [turn, { ...turn, by: "desk" }, { ...turn, by: "desk", steps: [] }].map(
      (entry) => rows([{ ...entry, steps: [...entry.steps] }], english)[0]?.meta,
    );
    expect(metas[0]).toMatch(/ · 1 errand$/);
    expect(metas[1]).toMatch(/ · done at once$/);
    expect(metas[2]).toMatch(/ · done at once$/);
  });

  it("marks an entry too long to show whole, by what was asked and answered together", () => {
    const short = {
      kind: "fact",
      id: "f",
      text: "Likes tea",
      by: "eris",
      at: "2026-11-05T00:00:00Z",
    } as const;
    const wordy = { ...short, id: "g", text: "a".repeat(LONG + 1) };
    const [a, b, c] = rows([short, wordy, longEpisode()], english);
    expect([a?.long, b?.long, c?.long]).toEqual([false, true, true]);
  });

  it("says what is empty", () => {
    expect(emptyText("all", "", english)).toContain("remembers nothing yet");
    expect(emptyText("fact", "", english)).toContain("no facts");
    expect(emptyText("all", "tea", english)).toContain("“tea”");
  });

  it("asks before forgetting everything, naming the kind and how many when all are shown", () => {
    expect(
      forgetAllQuestion({ filter: "fact", count: 2, more: false, query: "" }, english),
    ).toEqual({
      title: "Forget every fact?",
      body: "Eris will no longer know the 2 facts she keeps about you. This cannot be undone.",
      action: "Forget 2 facts",
      danger: true,
    });
    expect(
      forgetAllQuestion({ filter: "episode", count: 1, more: false, query: "" }, english),
    ).toMatchObject({
      title: "Forget every conversation?",
      body: expect.stringContaining("the one conversation"),
      action: "Forget 1 conversation",
    });
    const all = forgetAllQuestion({ filter: "all", count: 3, more: false, query: "" }, english);
    expect(all).toMatchObject({ title: "Forget everything?", action: "Forget everything" });
    expect(all.body).toContain("the 3 entries");
    // A page cut short or a search: the count shown is not all of them, so none is said.
    const more = forgetAllQuestion({ filter: "fact", count: 200, more: true, query: "" }, english);
    expect(more).toMatchObject({
      action: "Forget every fact",
      body: expect.not.stringContaining("200"),
    });
    const search = forgetAllQuestion(
      { filter: "fact", count: 1, more: false, query: "pnpm" },
      english,
    );
    expect(search.body).toContain("All of them, not only those that match “pnpm”.");
    expect(search.action).toBe("Forget every fact");
  });

  it("says what was forgotten", () => {
    expect(forgotText("fact", 2, english)).toBe("Forgot 2 facts.");
    expect(forgotText("episode", 1, english)).toBe("Forgot 1 conversation.");
    expect(forgotText("all", 3, english)).toBe("Forgot 3 entries.");
    expect(forgotText("all", 0, english)).toBe("There was nothing to forget.");
  });
});
