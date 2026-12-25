// @vitest-environment jsdom
// The card of Eris's turn in flight (FT-06, ADR 0409, ER-01): what she heard, the rows and her answer
// once each, a folded row's count in words, one working line with the star and Stop while the turn
// runs, a row that waits for the person offers Review, a short answer with no step stays soul text,
// and changes are announced once per state change.
import { afterEach, describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import type { Helper } from "./delegation";
import { mountTurnCard, THINKING_MS, type TurnActions } from "./turn-card";
import type { Row } from "./turn-model";

let clock = 0;
const acted: Array<[string, string]> = [];
const actions: TurnActions = {
  stop: () => acted.push(["stop", ""]),
  press: (row: Row) => acted.push(["press", row.key]),
  review: (row: Row) => acted.push(["review", row.key]),
  stopRun: (row: Row) => acted.push(["stop-run", row.key]),
  conversation: (row: Row) => acted.push(["conversation", row.key]),
  openConversation: (url: string) => acted.push(["open", url]),
};

function card() {
  clock = 0;
  acted.length = 0;
  const c = mountTurnCard(
    document,
    () => "en",
    () => clock,
    actions,
  );
  document.body.append(c.el);
  const q = <T extends Element = HTMLElement>(sel: string) =>
    c.el.querySelector<T & HTMLElement>(sel);
  const rows = () =>
    [...c.el.querySelectorAll<HTMLElement>(".turn-row")].map((r) => [
      r.querySelector(".turn-name")?.firstChild?.textContent,
      r.dataset.state,
    ]);
  return { c, q, rows };
}

const tool = (callId: string, command: string, provider: string, title?: string): BrainStep => ({
  kind: "tool",
  callId,
  command,
  provider,
  ...(title ? { title } : {}),
});
const result = (s: BrainStep, ok = true, message?: string): BrainStep => ({
  ...s,
  kind: "tool-result",
  ok,
  ...(message ? { message } : {}),
});

/** What a person sees in `el`: its text without hidden parts or what only a screen reader reads. */
function shown(el: Element): string {
  if ((el as HTMLElement).hidden || el.classList.contains("sr-only")) return "";
  return [...el.childNodes]
    .map((n) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? "") : shown(n as Element)))
    .join("");
}

afterEach(() => document.body.replaceChildren());

describe("the turn card", () => {
  it("the_answer_fills_as_deltas_arrive", () => {
    const { c, q } = card();
    c.begin("Summarise my mail");
    const mail = tool("c1", "endue.mail.latest", "endue.mail", "Latest mail");
    c.step(mail);
    expect(c.showing()).toBe(true);
    expect(q(".turn-line")?.textContent).toBe("You wrote “Summarise my mail”");
    c.step(result(mail));
    c.answer("You have two");
    expect(q(".turn-answer")?.textContent).toBe("You have two");
    c.answer("You have two new messages.");
    expect(q(".turn-answer")?.textContent).toBe("You have two new messages.");
    expect(q(".turn-answer")?.hidden).toBe(false);
  });

  it("the_card_reads_heard_then_rows_then_answer", () => {
    const { c, q } = card();
    c.begin("Summarise my mail", [], true);
    // Her answer may start before the row it follows: the card's order holds all the same.
    c.answer("Two new messages.");
    const mail = tool("c1", "endue.mail.latest", "endue.mail", "Latest mail");
    c.step(mail);
    c.step(result(mail));
    // The parts that scroll in the card's body, then the working line at its foot.
    const parts = [...c.el.querySelectorAll(":scope > .turn-body > *, :scope > .turn-working")]
      .filter((el) => !(el as HTMLElement).hidden && !el.classList.contains("sr-only"))
      .map((el) => el.classList[0]);
    expect(parts).toEqual(["turn-line", "turn-rows", "turn-answer", "turn-working"]);
    expect(q(".turn-line-label")?.textContent).toBe("Heard");
    expect(q(".turn-line")?.textContent).toBe("Heard “Summarise my mail”");
    expect(shown(c.el).split("Summarise my mail").length - 1).toBe(1);
    expect(shown(c.el).split("Two new messages.").length - 1).toBe(1);
    // A line the person typed is what they wrote, not what she heard.
    c.begin("Summarise my mail");
    c.step(mail);
    expect(q(".turn-line-label")?.textContent).toBe("You wrote");
  });

  it("a_folded_row_says_its_count_in_words", () => {
    const { c, q } = card();
    c.begin("Check my mail");
    const call = (n: number) => tool(`c${n}`, "endue.mail.latest", "endue.mail", "Latest mail");
    const said = () => [
      q(".turn-say")?.textContent,
      q(".turn-row-main")?.getAttribute("aria-label"),
    ];
    const run = (n: number, start: number, end: number) => {
      clock = start;
      c.step(call(n));
      clock = end;
      c.step(result(call(n)));
    };
    run(1, 0, 1200);
    expect(said()).toEqual(["Latest mail · 1.2 s", "Mail: Latest mail · 1.2 s"]);
    run(2, 2000, 3000);
    expect(said()).toEqual([
      "Latest mail · 2 times · 3.0 s",
      "Mail: Latest mail · 2 times · 3.0 s",
    ]);
    run(3, 4000, 6000);
    run(4, 7000, 9000);
    expect(said()).toEqual([
      "Latest mail · 4 times · 9.0 s",
      "Mail: Latest mail · 4 times · 9.0 s",
    ]);
    expect(c.el.textContent).not.toContain("×");
    expect(q(".turn-count")).toBeNull();
  });

  it("stop_reads_in_the_language_of_the_turn_not_of_the_card_made_before_it_issue_1680", () => {
    // The card is made while the desk still speaks the computer's language (Korean here), and
    // desk.language says English before her first turn.
    let lang: "ko" | "en" = "ko";
    clock = 0;
    const c = mountTurnCard(
      document,
      () => lang,
      () => clock,
      actions,
    );
    document.body.append(c.el);
    lang = "en";
    c.begin("Tidy up");
    clock = THINKING_MS + 500;
    c.tick();
    expect(c.el.querySelector(".turn-working .turn-stop")?.textContent).toBe("Stop");
    // What a screen reader hears of the card is in that language too.
    const labels = [c.el, c.el.querySelector(".turn-rows"), c.el.querySelector(".turn-progress")];
    expect(labels.map((el) => el?.getAttribute("aria-label"))).toEqual([
      "Eris at work",
      "What Eris goes to",
      "How far along",
    ]);
  });

  it("the_working_line_shows_only_while_the_turn_runs", () => {
    const { c, q } = card();
    const line = () => q(".turn-working");
    const words = () => q(".turn-working-text")?.textContent;
    c.begin("Tidy up");
    clock = THINKING_MS + 500;
    c.tick();
    expect(line()?.hidden).toBe(false);
    expect(words()).toBe("Eris is thinking · 2 s");
    const a = tool("c1", "endue.mail.archive", "endue.mail", "Archive mail");
    c.step(a);
    clock = 3000;
    c.tick();
    // The last line: the star, the words, Stop.
    const last = [...c.el.children].filter((el) => !el.classList.contains("sr-only")).at(-1);
    expect(last).toBe(line());
    expect(q(".turn-working > .turn-mark")).not.toBeNull();
    expect(words()).toBe("Eris is still working · 3 s");
    const stop = q<HTMLButtonElement>(".turn-working .turn-stop");
    expect(stop?.hidden).toBe(false);
    stop?.click();
    expect(acted.at(-1)).toEqual(["stop", ""]);
    c.step(result(a));
    c.answer("Tidied: 12 messages archived.");
    clock = 4000;
    expect(c.end({ text: "Tidied: 12 messages archived." })).toBe(true);
    expect(line()?.hidden).toBe(true);
    expect(q(".turn-rows")?.hidden).toBe(false);
    expect(q(".turn-answer")?.hidden).toBe(false);
    expect(shown(c.el)).not.toMatch(/Done · \d+ steps/);
    expect(q(".turn-fold")).toBeNull();
    // A turn that failed or was stopped keeps its rows too, and the line goes as well.
    for (const reply of [
      { text: "", reason: "failed" as const },
      { text: "Stopped.", reason: "stopped" as const },
    ]) {
      c.begin("Tidy up");
      c.step(a);
      expect(line()?.hidden).toBe(false);
      c.end(reply);
      expect(line()?.hidden).toBe(true);
      expect(q(".turn-rows")?.hidden).toBe(false);
    }
  });

  it("a_row_that_needs_the_person_offers_review", () => {
    const { c, q, rows } = card();
    c.begin("Save the draft");
    c.step(tool("c1", "endue.files.write", "endue.files", "Save a file"));
    c.needs("a-1", true);
    expect(rows()).toEqual([["Files", "needs"]]);
    const main = q(".turn-row-main");
    expect(main?.getAttribute("aria-label")).toBe("Files: Needs your answer");
    q<HTMLButtonElement>("[data-act=review]")?.click();
    main?.click();
    expect(acted).toEqual([
      ["review", "app:endue.files"],
      ["press", "app:endue.files"],
    ]);
    c.needs("a-1", false);
    expect(q("[data-act=review]")).toBeNull();
    q<HTMLButtonElement>(".turn-stop")?.click();
    expect(acted.at(-1)).toEqual(["stop", ""]);
  });

  it("a_short_answer_with_no_step_shows_no_card", () => {
    const { c } = card();
    c.begin("Hi");
    c.answer("Hello.");
    expect(c.showing()).toBe(false);
    expect(c.end({ text: "Hello." })).toBe(false);
    expect(c.showing()).toBe(false);
    // A long one, or a failure, stays her card's text, as before: the turn's card is for the work.
    c.begin("Tell me a story");
    c.answer("Once upon a time ".repeat(6));
    expect(c.showing()).toBe(false);
    expect(c.end({ text: "Once upon a time ".repeat(6) })).toBe(false);
    c.begin("Hi");
    expect(c.end({ text: "I can't reach endue right now.", reason: "no_brain" })).toBe(false);
  });

  it("a_slow_turn_with_no_step_shows_thinking_with_stop", () => {
    const { c, q } = card();
    c.begin("Write me a long plan");
    c.tick();
    expect(c.showing()).toBe(false);
    clock = THINKING_MS - 1;
    c.tick();
    expect(c.showing()).toBe(false);
    // Past the moment, the card says she is thinking, and Stop stops her.
    clock = THINKING_MS + 500;
    c.tick();
    expect(c.showing()).toBe(true);
    expect(q(".turn-working-text")?.textContent).toBe("Eris is thinking · 2 s");
    const stop = q<HTMLButtonElement>(".turn-stop");
    expect(stop?.hidden).toBe(false);
    stop?.click();
    expect(acted).toEqual([["stop", ""]]);
    // Once it ends with no step, her card's text says the rest, as before.
    expect(c.end({ text: "Stopped.", reason: "stopped" })).toBe(false);
    expect(c.showing()).toBe(false);
  });

  it("the_work_she_handed_on_shows_as_it_stands_after_her_answer", () => {
    const { c, q } = card();
    c.begin("Say hello to my agents");
    const hand = tool("c1", "desk.eris.delegate", "desk", "Delegate work");
    c.step(hand);
    c.step(result(hand));
    const job = (id: string, name: string, state: Helper["state"], text = ""): Helper => ({
      id,
      batch: "batch-1",
      source: "endue",
      agent: id,
      task: "Hello",
      name,
      state,
      text,
    });
    c.work([job("a", "Hardware", "queued"), job("b", "Hacker", "queued")]);
    c.answer("I sent hello to both. They are queued.");
    c.end({ text: "I sent hello to both. They are queued." });
    expect(c.showing()).toBe(true);
    const states = () =>
      [...c.el.querySelectorAll<HTMLElement>(".turn-helper")].map((li) => [
        li.querySelector("strong")?.textContent,
        li.dataset.state,
        li.querySelector(".turn-helper-state")?.textContent,
        li.querySelector(".turn-helper-note")?.textContent ?? "",
      ]);
    expect(q(".turn-helpers")?.getAttribute("aria-label")).toBe("Delegated work");
    expect(states()).toEqual([
      ["Hardware", "queued", "Queued", ""],
      ["Hacker", "queued", "Queued", ""],
    ]);
    // The results come after her answer ended, and the card says them, with why when it can.
    c.work([
      { ...job("a", "Hardware", "needs_input", "May I search the web?"), conversationUrl: "u1" },
      job("b", "Hacker", "failed"),
    ]);
    expect(states()).toEqual([
      ["Hardware", "needs_input", "Needs your answer", "May I search the web?"],
      [
        "Hacker",
        "failed",
        "Failed",
        "endue AI did not say why. Open the conversation to see what happened.",
      ],
    ]);
    q<HTMLButtonElement>('.turn-helper [data-act="conversation"]')?.click();
    expect(acted).toEqual([["open", "u1"]]);
    // A new turn starts with no work of its own.
    c.begin("Thanks");
    expect(q(".turn-helpers")?.hidden).toBe(true);
  });

  it("each_row_of_handed_work_leads_with_its_agents_face", () => {
    const faces: string[] = [];
    const c = mountTurnCard(
      document,
      () => "en",
      () => 0,
      actions,
      undefined,
      (row) => {
        faces.push(row.agent);
        const face = document.createElement("span");
        face.className = "eris-face";
        face.textContent = row.name.slice(0, 1);
        return face;
      },
    );
    document.body.append(c.el);
    c.begin("Say hello to my agents");
    const hand = tool("c1", "desk.eris.delegate", "desk", "Delegate work");
    c.step(hand);
    c.step(result(hand));
    const job = (agent: string, name: string): Helper => ({
      id: `batch-1-${agent}`,
      batch: "batch-1",
      source: "endue",
      agent,
      task: "Hello",
      name,
      state: "running",
      text: "",
    });
    c.work([job("hw", "Hardware"), job("hk", "Hacker")]);
    const shown = [...c.el.querySelectorAll(".turn-helper")].map((li) => [
      li.querySelector(".eris-face")?.textContent,
      li.querySelector("strong")?.textContent,
    ]);
    expect(shown).toEqual([
      ["H", "Hardware"],
      ["H", "Hacker"],
    ]);
    expect(faces).toEqual(["hw", "hk"]);
  });

  it("the_card_is_announced_once_per_state_change", () => {
    const { c, q } = card();
    const told: string[] = [];
    const live = q(".sr-only");
    expect(live?.getAttribute("aria-live")).toBe("polite");
    new MutationObserver(() => told.push(live?.textContent ?? "")).observe(live as Node, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    c.begin("Read the report");
    const read = tool("c1", "endue.files.read", "endue.files", "Read a file");
    c.step(read);
    return Promise.resolve().then(() => {
      const after = told.length;
      for (const soFar of ["The", "The report", "The report says"]) c.answer(soFar);
      c.tick();
      return Promise.resolve().then(() => {
        expect(told.length).toBe(after);
        c.step(result(read, false, "no such file: report.md"));
        return Promise.resolve().then(() => {
          expect(told.length).toBe(after + 1);
          expect(told.at(-1)).toBe("Files: Read a file failed: no such file: report.md");
        });
      });
    });
  });
});

// #1322 (JV-25): how far along the turn is, in the working line, with the kit's bar.
describe("the turn card's progress", () => {
  it("shows how far along in the working line, with a bar for the percentage, until it ends", () => {
    const { c, q } = card();
    c.begin("Sort my mail");
    const mail = tool("c1", "endue.mail.latest", "endue.mail", "Latest mail");
    c.step(mail);
    expect(c.at()).toBe("Mail");
    clock = 12_000;
    c.progress({ text: "1 of 3 · 33%", percent: 33 });
    expect(q(".turn-working-text")?.textContent).toBe("1 of 3 · 33% · 12 s");
    const bar = q<HTMLProgressElement>(".turn-progress");
    expect(bar?.hidden).toBe(false);
    expect(bar?.value).toBe(33);
    expect(bar?.getAttribute("aria-label")).toBe("How far along");
    c.progress({ text: "Now: sorting." });
    expect(q(".turn-working-text")?.textContent).toBe("Now: sorting. · 12 s");
    expect(bar?.hidden).toBe(true);
    c.progress(null);
    expect(q(".turn-working-text")?.textContent).toBe("Eris is still working · 12 s");
    c.step(result(mail));
    expect(c.at()).toBeUndefined();
    c.end({ text: "Done." });
    expect(q(".turn-working")?.hidden).toBe(true);
  });
});

describe("the turn card's previous answer (#1479)", () => {
  const flip = "The word “flip” means to turn over.\n\nA Galaxy Z Flip folds top to bottom.";

  /** A turn that ran a step and answered `text`, so its card shows. */
  function answered(c: ReturnType<typeof card>["c"], line: string, text: string) {
    c.begin(line, [], true);
    const look = tool("c1", "endue.search.web", "endue.search", "Search");
    c.step(look);
    c.step(result(look));
    c.answer(text);
    c.end({ text });
  }

  it("a_new_turn_never_shows_the_last_answer_as_its_own", () => {
    const { c, q } = card();
    answered(c, "What does flip mean?", flip);
    expect(q(".turn-answer")?.hidden).toBe(false);
    c.begin("Hi, what's the weather today?", [], true);
    // The new line's answer is still to come: its place is empty, beside "Eris is thinking".
    expect(q(".turn-answer")?.hidden).toBe(true);
    expect(q(".turn-answer")?.textContent).toBe("");
    expect(q(".turn-line")?.textContent).toBe("Heard “Hi, what's the weather today?”");
    expect(c.showing()).toBe(true);
    expect(shown(q(".turn-working") as HTMLElement)).toContain("Eris is thinking");
    c.answer("It is sunny");
    expect(q(".turn-answer")?.textContent).toBe("It is sunny");
    expect(q(".turn-answer")?.hidden).toBe(false);
  });

  it("the_last_answer_stays_apart_under_previous_answer", () => {
    const { c, q } = card();
    answered(c, "What does flip mean?", flip);
    c.begin("Hi, what's the weather today?", [], true);
    const before = q(".turn-before");
    expect(before?.hidden).toBe(false);
    expect(before?.getAttribute("aria-label")).toBe("Previous answer");
    expect(q(".turn-before-head")?.textContent).toBe("Previous answer “What does flip mean?”");
    // Her answer in one run of words, two lines of it on screen; the whole is its title.
    expect(q(".turn-before-answer")?.textContent).toBe(
      "The word “flip” means to turn over. A Galaxy Z Flip folds top to bottom.",
    );
    expect(before?.title).toBe(flip);
    // First the previous answer, then the new line, then the working line.
    // The parts that scroll in the card's body, then the working line at its foot.
    const parts = [...c.el.querySelectorAll(":scope > .turn-body > *, :scope > .turn-working")]
      .filter((el) => !(el as HTMLElement).hidden && !el.classList.contains("sr-only"))
      .map((el) => el.className);
    expect(parts).toEqual(["turn-before", "turn-line", "turn-working"]);
    // The old answer is said once, apart; it is never the new turn's.
    expect(shown(c.el).split("A Galaxy Z Flip").length - 1).toBe(1);

    // The new answer comes in under the new line; the previous one stays above it, and the card
    // keeps the new answer even with no step of its own.
    c.answer("It is sunny.");
    expect(c.end({ text: "It is sunny." })).toBe(true);
    expect(c.showing()).toBe(true);
    expect(q(".turn-before")?.hidden).toBe(false);
    expect(q(".turn-answer")?.textContent).toBe("It is sunny.");
  });

  it("a_new_turn_that_fails_under_the_previous_answer_leaves_the_card", () => {
    const { c } = card();
    answered(c, "What does flip mean?", flip);
    c.begin("Hi, what's the weather today?", [], true);
    // Her failure is her card's own sentence, with its fix: the turn's card has nothing to hold.
    expect(c.end({ text: "", reason: "failed" })).toBe(false);
    expect(c.showing()).toBe(false);
  });

  it("nothing_on_screen_before_shows_no_previous_answer", () => {
    const { c, q } = card();
    // The person closed the card: the next turn starts without the old answer.
    answered(c, "What does flip mean?", flip);
    c.close();
    c.begin("What's the weather?", [], true);
    expect(q(".turn-before")?.hidden).toBe(true);
    expect(q(".turn-answer")?.hidden).toBe(true);

    // A short answer with no step was soul text, not the card's: nothing to keep apart.
    const fresh = card();
    fresh.c.begin("Thanks", [], true);
    fresh.c.answer("Any time.");
    fresh.c.end({ text: "Any time." });
    expect(fresh.c.showing()).toBe(false);
    fresh.c.begin("What's the weather?", [], true);
    expect(fresh.q(".turn-before")?.hidden).toBe(true);
    expect(fresh.c.showing()).toBe(false);
    clock = THINKING_MS;
    fresh.c.tick();
    expect(fresh.c.showing()).toBe(true);
    expect(fresh.q(".turn-answer")?.hidden).toBe(true);

    // Closing the card takes the previous answer with it.
    answered(c, "What does flip mean?", flip);
    c.begin("And tomorrow?", [], true);
    expect(q(".turn-before")?.hidden).toBe(false);
    c.close();
    expect(q(".turn-before")?.hidden).toBe(true);
  });
});
