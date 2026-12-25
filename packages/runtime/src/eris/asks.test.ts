// Eris asks one question at a time and hears the answer in words (ADR 0621): her caption, her
// voice, the HUD, a tier 3 question's number, unclear answers, later, and the empty chair.
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { ASK_NOW, answerAsk, onAsking } from "./ask-mount";
import { type Ask, asksFor, LATER_MS } from "./asks";

const ask = (id: string, more: Partial<Ask> = {}): Ask => ({
  id,
  kind: "approval",
  line: `Shall Codex do ${id}?`,
  tier: 2,
  yes: vi.fn(),
  no: vi.fn(),
  ...more,
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});
const desk = (options: Parameters<typeof askDesk>[0] = {}) => {
  const d = askDesk(options);
  offs.push(d.off);
  return d;
};

describe("what Eris asks", () => {
  it("asks one question at a time: caption, HUD, aloud only while her voice is on", async () => {
    const d = desk();
    const first = ask("a");
    const second = ask("b");
    asksFor(d.store).add(first);
    asksFor(d.store).add(second);
    expect(d.said).toEqual(["Shall Codex do a?"]);
    expect(d.shown).toEqual(["Shall Codex do a?"]);
    expect(d.aloud).not.toHaveBeenCalled();
    await expect(answerAsk(d.ctx, "yes")).resolves.toBe("Done, going ahead.");
    expect(first.yes).toHaveBeenCalledOnce();
    await settle(d);
    expect(d.said.at(-1)).toBe("Shall Codex do b?");
    await expect(answerAsk(d.ctx, "no")).resolves.toBe("All right, I won’t.");
    expect(second.no).toHaveBeenCalledOnce();

    const loud = desk({ manner: { voice: true } });
    asksFor(loud.store).add(ask("c"));
    expect(loud.aloud).toHaveBeenCalledWith("Shall Codex do c?", "en");
  });

  it("a tier 3 question shows its number but never says it, and only the number answers yes", async () => {
    const d = desk({ manner: { voice: true }, random: 0.32 });
    const send = ask("send", { tier: 3 });
    asksFor(d.store).add(send);
    expect(d.said.at(-1)).toBe("Shall Codex do send? Number: 38");
    expect(d.shown.at(-1)).toContain("38");
    const spoken = String(d.aloud.mock.calls.at(-1)?.[0]);
    expect(spoken).not.toContain("38");
    expect(spoken).toContain("say the number on the screen");
    await expect(answerAsk(d.ctx, "yes")).resolves.toBe(
      "Say the number on the screen to go ahead.",
    );
    await expect(answerAsk(d.ctx, "12")).resolves.toBe(
      "That isn’t the number. Say the one on the screen.",
    );
    expect(send.yes).not.toHaveBeenCalled();
    await expect(answerAsk(d.ctx, "38")).resolves.toBe("Done, going ahead.");
    expect(send.yes).toHaveBeenCalledOnce();
  });

  it("an unclear answer gets one question back; the next goes on to her", async () => {
    const d = desk();
    asksFor(d.store).add(ask("a"));
    await expect(answerAsk(d.ctx, "hmm")).resolves.toBe("Shall I go ahead? Say yes or no.");
    expect(answerAsk(d.ctx, "hmm")).toBeUndefined();
    expect(asksFor(d.store).asked()?.ask.id).toBe("a");
  });

  it("leaves a line that is no answer to her, and the question keeps waiting", () => {
    const d = desk();
    asksFor(d.store).add(ask("a"));
    expect(answerAsk(d.ctx, "what is on my calendar tomorrow afternoon")).toBeUndefined();
    expect(asksFor(d.store).asked()?.ask.id).toBe("a");
  });

  it("later puts the question off for ten minutes", async () => {
    const d = desk();
    asksFor(d.store).add(ask("a"));
    await expect(answerAsk(d.ctx, "later")).resolves.toBe("I’ll ask again later.");
    await settle(d);
    expect(d.said).toEqual(["Shall Codex do a?"]);
    d.advance(LATER_MS - 60_000);
    d.input();
    expect(d.said).toEqual(["Shall Codex do a?"]);
    d.advance(60_001);
    expect(d.said).toEqual(["Shall Codex do a?", "Shall Codex do a?"]);
  });

  it("asks nobody while the person is away, and how many waited once they are back", () => {
    const d = desk();
    d.sight("hidden");
    asksFor(d.store).add(ask("a"));
    asksFor(d.store).add(ask("b"));
    expect(d.said).toEqual([]);
    d.sight("visible");
    expect(d.said).toEqual([
      "While you were away, 2 things waited for your answer. Shall Codex do a?",
    ]);

    const idle = desk();
    idle.advance(6 * 60_000);
    asksFor(idle.store).add(ask("c"));
    expect(idle.said).toEqual([]);
    idle.input();
    expect(idle.said).toEqual(["Shall Codex do c?"]);
  });

  it("asks a call of the turn the person started at once, even while she thinks", () => {
    const d = desk();
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    asksFor(d.store).add(ask("other"));
    expect(d.said).toEqual([]);
    asksFor(d.store).add(ask("mine", { urgent: true }));
    expect(d.said).toEqual(["Shall Codex do mine? 1 more after this one."]);
  });

  it("her caption and voice say how many more wait after this one (JV-17b)", () => {
    const d = desk({ manner: { voice: true } });
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    for (const id of ["a", "b", "c"]) asksFor(d.store).add(ask(id));
    d.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    expect(d.said).toEqual(["Shall Codex do a? 2 more after this one."]);
    expect(d.aloud).toHaveBeenCalledWith("Shall Codex do a? 2 more after this one.", "en");
  });

  it("all of them allows every waiting call once, only when none takes a number", async () => {
    const d = desk();
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    const calls = ["a", "b", "c"].map((id) => ask(id));
    for (const call of calls) asksFor(d.store).add(call);
    d.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    await expect(answerAsk(d.ctx, "다 해")).resolves.toBe("Done, all 3 go ahead.");
    for (const call of calls) expect(call.yes).toHaveBeenCalledOnce();
    expect(asksFor(d.store).list()).toEqual([]);

    const careful = desk();
    careful.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    const plain = ask("d");
    const send = ask("send", { tier: 3 });
    asksFor(careful.store).add(plain);
    asksFor(careful.store).add(send);
    careful.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    await expect(answerAsk(careful.ctx, "all of them")).resolves.toBe(
      "One of them can’t be taken back, so I’ll ask one at a time.",
    );
    expect(plain.yes).not.toHaveBeenCalled();
    expect(send.yes).not.toHaveBeenCalled();
    expect(asksFor(careful.store).asked()?.ask.id).toBe("d");
  });

  it("a spoken answer counts only within the answer window; a typed one any time", async () => {
    const d = desk();
    asksFor(d.store).add(ask("a"));
    d.advance(9_000);
    await expect(answerAsk(d.ctx, "yes", { spoken: true })).resolves.toBe("Done, going ahead.");
    asksFor(d.store).add(ask("b"));
    await settle(d);
    d.advance(11_000);
    expect(answerAsk(d.ctx, "yes", { spoken: true })).toBeUndefined();
    expect(d.shown.at(-1)).toBe("Shall Codex do b?");
    await expect(answerAsk(d.ctx, "yes")).resolves.toBe("Done, going ahead.");

    const wide = desk({ settings: { "desk.eris.answer-window": 20 } });
    asksFor(wide.store).add(ask("c"));
    wide.advance(15_000);
    await expect(answerAsk(wide.ctx, "no", { spoken: true })).resolves.toBe("All right, I won’t.");
  });

  it("past the window a spoken go-ahead by name still counts, a plain yes does not (ADR 0920)", async () => {
    const d = desk();
    const call = ask("a");
    asksFor(d.store).add(call);
    d.advance(60_000);
    expect(answerAsk(d.ctx, "yes", { spoken: true })).toBeUndefined();
    expect(answerAsk(d.ctx, "go ahead and tell me the time", { spoken: true })).toBeUndefined();
    await expect(answerAsk(d.ctx, "Proceed.", { spoken: true })).resolves.toBe(
      "Done, going ahead.",
    );
    expect(call.yes).toHaveBeenCalledOnce();
    // A no by name past the window is no answer either: it goes on to her as any line does.
    asksFor(d.store).add(ask("b"));
    await settle(d);
    d.advance(60_000);
    expect(answerAsk(d.ctx, "don't allow", { spoken: true })).toBeUndefined();
  });

  it("her own question heard back is no answer, and no answer counts while she asks", async () => {
    const d = desk({ manner: { voice: true }, slowVoice: true });
    const heard = vi.fn();
    offs.push(onAsking(d.store, heard));
    const call = ask("a");
    asksFor(d.store).add(call);
    // While she asks aloud, her follow-up ear closes and nothing she hears answers.
    expect(heard).toHaveBeenCalledOnce();
    expect(answerAsk(d.ctx, "yes", { spoken: true })).toBeUndefined();
    await expect(answerAsk(d.ctx, "Shall Codex do a?", { spoken: true })).resolves.toBe("");
    await d.spoken();
    // Her question, heard from the speaker after she ends, is dropped too; the person's yes counts.
    await expect(answerAsk(d.ctx, "shall codex do a", { spoken: true })).resolves.toBe("");
    expect(call.yes).not.toHaveBeenCalled();
    await expect(answerAsk(d.ctx, "yes", { spoken: true })).resolves.toBe("Done, going ahead.");
    expect(call.yes).toHaveBeenCalledOnce();
  });

  it("desk.eris.ask-now asks the waiting question again", async () => {
    const d = desk();
    asksFor(d.store).add(ask("a"));
    await expect(d.run(ASK_NOW)).toEqual({ asked: true });
    expect(d.said).toEqual(["Shall Codex do a?", "Shall Codex do a?"]);
  });
});

describe("the question in front, for the talk line (ADR 0725)", () => {
  it("tells who listens when a question is put, answered, dropped or cleared", () => {
    const d = desk();
    const asks = asksFor(d.store);
    const told = vi.fn();
    offs.push(asks.onFront(told));
    asks.add(ask("a"));
    const added = told.mock.calls.length;
    expect(added).toBeGreaterThan(0);
    expect(asks.asked()?.ask.id).toBe("a");
    asks.clear();
    expect(told.mock.calls.length).toBeGreaterThan(added);
    const cleared = told.mock.calls.length;
    asks.put(ask("a"));
    expect(told.mock.calls.length).toBeGreaterThan(cleared);
    asks.drop("a");
    expect(asks.asked()).toBeUndefined();
  });
});
