// @vitest-environment jsdom
// Her words on the desk can be read whole and found again (#161 findings 6 and 12, #158 finding
// 14): the card stays inside the desk wherever she floats, a long line is kept as text, and "Show
// what Eris said" opens her conversations (said-history.test.ts). With the card of her turn in it
// (ER-01), the words she heard and her answer each show once, whatever order they come in, and a
// new turn takes the place of what the last one kept.
import { describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { prose } from "./prose";
import { isLong, mountSaid, placeSaid } from "./said";
import { REFUSED_LINES } from "./talk";
import { mountTurnCard, type TurnCard } from "./turn-card";

const DESK = { width: 1280, height: 800 };
const her = (x: number, y: number) => ({ x, y, width: 128, height: 138 });

describe("where her card goes", () => {
  it("under her, centred on her, as wide as the soul text was", () => {
    expect(placeSaid(her(576, 40), DESK)).toEqual({
      left: 400,
      top: 190,
      width: 480,
      maxHeight: 594,
    });
  });

  it("inside the desk with 16 px to spare when she floats at an edge", () => {
    expect(placeSaid(her(0, 40), DESK).left).toBe(16);
    const right = placeSaid(her(1152, 40), DESK);
    expect(right.left + right.width).toBe(DESK.width - 16);
  });

  it("above her when there is more room above, never past the desk's edges", () => {
    const low = placeSaid(her(576, 640), DESK);
    expect(low).toEqual({ left: 400, bottom: 172, width: 480, maxHeight: 612 });
    const narrow = placeSaid(her(0, 40), { width: 400, height: 500 });
    expect(narrow.width).toBe(368);
  });

  it("the_card_does_not_cover_the_field_in_use", () => {
    // She floats over the window in use, its field just under her: the card goes above her.
    const field = { x: 420, y: 460, width: 440, height: 36 };
    const over = placeSaid(her(576, 300), DESK, { field });
    expect(over.bottom).toBe(DESK.height - 300 + 12);
    // A field above her and the talk line below: beside her, on the side that covers neither.
    const both = placeSaid(her(400, 300), DESK, {
      field: { ...field, y: 200 },
      line: { x: 400, y: 460, width: 480, height: 48 },
    });
    expect(both).toEqual({ left: 16, top: 300, width: 372, maxHeight: 484 });
    // Nothing to keep clear of: where it always went.
    expect(placeSaid(her(576, 40), DESK, {})).toEqual(placeSaid(her(576, 40), DESK));
  });

  it("goes over her question on the talk line, which stands in front of her", () => {
    // The question reaches past her on both sides and over her, so no side of her is clear of it.
    const line = { x: 420, y: 560, width: 440, height: 220 };
    const over = placeSaid(her(576, 600), DESK, { line });
    expect(over).toEqual({ left: 400, bottom: DESK.height - 560 + 12, width: 480, maxHeight: 532 });
    // A question as tall as the desk leaves no room there: where it always went.
    const tall = { ...line, y: 60, height: 720 };
    expect(placeSaid(her(576, 600), DESK, { line: tall })).toEqual(placeSaid(her(576, 600), DESK));
  });

  it("it_opens_from_the_talk_line_while_she_rests_there", () => {
    const line = { x: 380, y: 720, width: 520, height: 48 };
    const low = placeSaid(her(380, 720), DESK, { line, resting: true });
    expect(low).toEqual({ left: 400, bottom: DESK.height - 720 + 12, width: 480, maxHeight: 692 });
    // A talk line high on the desk: the card opens under it.
    const high = placeSaid(her(380, 40), DESK, {
      line: { ...line, y: 40 },
      resting: true,
    });
    expect(high.top).toBe(40 + 48 + 12);
  });
});

describe("what is kept as text", () => {
  it("a line longer than one line of soul text, or of more than one paragraph", () => {
    expect(isLong("Good morning. Eris has your day ready.")).toBe(false);
    expect(isLong("Something went wrong on my side. Try that again in a moment.")).toBe(false);
    expect(isLong("x".repeat(61))).toBe(true);
    expect(isLong("one\ntwo")).toBe(true);
    // Her refusal line is a spoken line: soul text that leaves, not a card to close.
    expect(isLong(REFUSED_LINES.en) || isLong(REFUSED_LINES.ko)).toBe(false);
  });

  it("reads as a person reads it: a heading, a list, bold and code, never markup", () => {
    const blocks = prose(
      document,
      "# Plan\n\n- **one** thing\n- `two`\n\n<img src=x onerror=alert(1)>",
    );
    expect(blocks.map((b) => b.tagName)).toEqual(["P", "UL", "P"]);
    expect(blocks.map((b) => b.textContent)).toEqual([
      "Plan",
      "one thingtwo",
      "<img src=x onerror=alert(1)>",
    ]);
    expect([...(blocks[1]?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "one thing",
      "two",
    ]);
    expect(blocks[1]?.querySelector("strong")?.textContent).toBe("one");
    expect(blocks[1]?.querySelector("code")?.textContent).toBe("two");
    expect(document.querySelectorAll("img")).toHaveLength(0);
  });
});

/** What a person sees in `el`: its text without hidden parts or what only a screen reader reads. */
function shown(el: Element | null | undefined): string {
  if (!el || (el as HTMLElement).hidden || el.classList.contains("sr-only")) return "";
  return [...el.childNodes]
    .map((n) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? "") : shown(n as Element)))
    .join("");
}
const times = (text: string, part: string) => text.split(part).length - 1;

describe("her card", () => {
  function desk(turn?: TurnCard) {
    const commands = new Map<string, () => unknown>();
    const ran: string[] = [];
    const ctx = {
      store: new Store(emptyState("en")),
      runtime: {
        commands: {
          define: (id: string, spec: { run: () => unknown }) => {
            commands.set(id, spec.run);
            return () => commands.delete(id);
          },
          run: (id: string) => {
            ran.push(id);
            return Promise.resolve();
          },
        },
      },
    } as unknown as ShellCtx;
    const soul = document.createElement("div");
    soul.className = "soul";
    const said = mountSaid(document.body, ctx, soul, turn);
    const card = () => document.querySelector<HTMLElement>(".eris-said");
    const text = () => card()?.querySelector(".eris-said-text")?.textContent ?? "";
    return { said, card, text, soul, commands, ran };
  }

  it("a_no_brain_line_offers_choose_a_brain", () => {
    const d = desk();
    d.said.fail("I can't reach endue right now.", "no_brain");
    d.said.update(false);
    expect(d.card()?.hidden).toBe(false);
    expect(d.text()).toContain("I can't reach endue");
    const fix = d.card()?.querySelector<HTMLButtonElement>("[data-fix=no_brain]");
    expect(fix?.textContent).toBe("Choose a brain");
    fix?.click();
    expect(d.ran).toEqual(["desk.eris.model"]);
    expect(d.card()?.querySelector("[data-fix]")).toBeNull();
    d.said.dispose();
  });

  it("the_words_so_far_show_while_she_listens", () => {
    const d = desk();
    const heard = () => d.card()?.querySelector<HTMLElement>(".eris-said-heard");
    d.said.update(false);
    expect(d.card()?.hidden).toBe(true);
    d.said.hearing("what time");
    expect(d.card()?.hidden).toBe(false);
    expect(heard()?.hidden).toBe(false);
    expect(heard()?.textContent).toBe("what time");
    expect(heard()?.getAttribute("aria-live")).toBe("polite");
    d.said.hearing("what time is it");
    expect(heard()?.textContent).toBe("what time is it");
    // Her answer comes under the person's words, which stay as the turn's first line.
    d.said.say("It's ten past three, and the meeting with the design team starts at four.");
    expect(heard()?.textContent).toBe("what time is it");
    d.said.hearing("");
    expect(heard()?.hidden).toBe(true);
    d.said.dispose();
  });

  it("a_heard_line_result_stays_until_the_person_speaks_again", () => {
    const d = desk();
    const result = () => d.card()?.querySelector<HTMLElement>(".eris-said-shown");
    d.said.shown("“Scroll down”", "done");
    expect(d.card()?.hidden).toBe(false);
    expect(result()?.hidden).toBe(false);
    expect(result()?.dataset.mark).toBe("done");
    expect(result()?.textContent).toBe("“Scroll down”Done");
    expect(result()?.querySelector("svg")).not.toBeNull();
    // She listens again: the empty words of the next line do not clear it.
    d.said.hearing("");
    expect(result()?.hidden).toBe(false);
    // The person speaks: it makes room.
    d.said.hearing("open");
    expect(result()?.hidden).toBe(true);
    d.said.dispose();
  });

  it("a_question_that_waits_for_the_person_stays_while_they_answer", () => {
    const d = desk();
    const result = () => d.card()?.querySelector<HTMLElement>(".eris-said-shown");
    d.said.shown("“Restart”? Say “yes” or “cancel”.", "asking");
    d.said.hearing("yes");
    expect(result()?.hidden).toBe(false);
    expect(result()?.dataset.mark).toBe("asking");
    expect(result()?.querySelector(".eris-said-dot")).not.toBeNull();
    // The answer's own result takes its place.
    d.said.shown("“Restart”", "done");
    expect(result()?.dataset.mark).toBe("done");
    d.said.dispose();
  });

  it("a_failed_turn_offers_try_again_when_it_can_be_sent_again", () => {
    const d = desk();
    let again = 0;
    d.said.fail("I couldn't finish that.", "failed", () => {
      again += 1;
    });
    const button = d.card()?.querySelector<HTMLButtonElement>("[data-fix=again]");
    expect(button?.textContent).toBe("Try again");
    button?.click();
    expect(again).toBe(1);
    expect(d.card()?.querySelector("[data-fix]")).toBeNull();
    // No brain: both what fixes it and Try again.
    d.said.fail("I can't reach endue right now.", "no_brain", () => {});
    const fixes = [...(d.card()?.querySelectorAll<HTMLElement>("[data-fix]") ?? [])];
    expect(fixes.map((b) => b.dataset.fix)).toEqual(["no_brain", "again"]);
    d.said.dispose();
  });

  it("a_new_turn_clears_what_the_last_line_left", () => {
    const d = desk();
    const result = () => d.card()?.querySelector<HTMLElement>(".eris-said-shown");
    d.said.shown("“Restart”? Say “yes” or “cancel”.", "asking");
    d.said.fail("I couldn't finish that.", "failed", () => {});
    d.said.began();
    expect(result()?.hidden).toBe(true);
    expect(d.card()?.querySelector("[data-fix]")).toBeNull();
    d.said.dispose();
  });

  it("a_signed_out_line_offers_sign_in_and_other_failures_only_their_sentence", () => {
    const d = desk();
    d.said.fail("Sign in to endue so I can think with it.", "signed_out");
    d.card()?.querySelector<HTMLButtonElement>("[data-fix=signed_out]")?.click();
    expect(d.ran).toEqual(["desk.account.sign-in"]);
    d.said.fail("Something went wrong on my side.", "failed");
    expect(d.card()?.querySelector("[data-fix]")).toBeNull();
    // The next line clears what the last failure offered.
    d.said.fail("I can't reach endue right now.", "no_brain");
    d.said.say("Hello.");
    expect(d.card()?.querySelector("[data-fix]")).toBeNull();
    d.said.dispose();
  });

  it("keeps a long line until the person closes it, its button or Escape", () => {
    const d = desk();
    const long = "a long answer ".repeat(10).trim();
    expect(d.said.say(long)).toBe(true);
    d.said.update(false);
    expect(d.card()?.hidden).toBe(false);
    expect(d.card()?.classList.contains("popover")).toBe(true);
    expect(d.text()).toBe(long);
    d.card()?.querySelector<HTMLButtonElement>(".eris-said-close")?.click();
    expect(d.card()?.hidden).toBe(true);
    expect(d.said.say("Short.")).toBe(false);
    expect(d.said.say(long)).toBe(true);
    d.said.update(false);
    expect(d.card()?.hidden).toBe(false);
    d.card()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(d.card()?.hidden).toBe(true);
    d.said.dispose();
  });

  it("shows a short line while its soul text shows, and a new line ends a kept one", () => {
    const d = desk();
    d.said.say("x".repeat(80));
    expect(d.said.say("Done.")).toBe(false);
    d.said.update(true);
    expect(d.card()?.hidden).toBe(false);
    expect(d.text()).toBe("");
    d.said.update(false);
    expect(d.card()?.hidden).toBe(true);
    d.said.dispose();
    expect(d.card()).toBeNull();
  });

  it("the_heard_words_and_the_answer_show_once_in_every_event_order", () => {
    const words = "what is on my calendar today";
    const reply =
      "Three meetings today: the design review at ten, lunch with Mina, and a call at four.";
    const call: BrainStep = {
      kind: "tool",
      callId: "c1",
      command: "endue.calendar.today",
      provider: "endue.calendar",
      title: "Today's events",
    };
    type Event = "hear" | "begin" | "step" | "result" | "answer" | "end" | "say";
    const orders: Event[][] = [
      // Heard before the card shows; the answer streams after the last row ended.
      ["hear", "begin", "step", "result", "answer", "end", "say"],
      // Heard before; the answer streams while the row still works.
      ["hear", "begin", "step", "answer", "result", "end", "say"],
      // Heard after the card shows (a late final transcript); the answer after the row, said early.
      ["begin", "step", "hear", "result", "answer", "say", "end"],
      // Heard after; the answer before the row ends.
      ["begin", "step", "hear", "answer", "result", "end", "say"],
    ];
    for (const order of orders) {
      let clock = 0;
      const turn = mountTurnCard(
        document,
        () => "en",
        () => clock,
        {
          stop() {},
          press() {},
          review() {},
          stopRun() {},
          conversation() {},
          openConversation() {},
        },
      );
      const d = desk(turn);
      const heard = () => d.card()?.querySelector<HTMLElement>(".eris-said-heard");
      const run: Record<Event, () => void> = {
        hear: () => d.said.hearing(words),
        begin: () => {
          d.said.began(true);
          turn.begin(words, [], true);
        },
        step: () => turn.step(call),
        result: () => turn.step({ ...call, kind: "tool-result", ok: true }),
        answer: () => {
          turn.answer(reply.slice(0, 30));
          turn.answer(reply);
        },
        end: () => void turn.end({ text: reply }),
        say: () => void d.said.say(reply),
      };
      for (const event of order) {
        clock += 400;
        run[event]();
        d.said.update(false);
        const text = shown(d.card());
        expect(times(text, words), `${order.join(" ")}: ${event}`).toBeLessThanOrEqual(1);
        expect(times(text, reply), `${order.join(" ")}: ${event}`).toBeLessThanOrEqual(1);
        if (turn.showing()) expect(heard()?.hidden, `${order.join(" ")}: ${event}`).toBe(true);
      }
      const text = shown(d.card());
      expect(times(text, words), order.join(" ")).toBe(1);
      expect(times(text, reply), order.join(" ")).toBe(1);
      expect(shown(turn.el)).toContain(`Heard “${words}”`);
      d.said.dispose();
    }
  });

  it("a_new_turn_takes_the_place_of_a_kept_answer", () => {
    let clock = 0;
    const turn = mountTurnCard(
      document,
      () => "en",
      () => clock,
      {
        stop() {},
        press() {},
        review() {},
        stopRun() {},
        conversation() {},
        openConversation() {},
      },
    );
    const d = desk(turn);
    const long = "Here is the whole story of the week, from Monday's launch to Friday's review.";
    expect(d.said.say(long)).toBe(true);
    d.said.update(false);
    expect(d.text()).toBe(long);
    // The next turn begins: the kept answer goes, before and once her turn's card shows.
    d.said.began();
    turn.begin("Plan next week");
    d.said.update(false);
    expect(times(shown(d.card()), long)).toBe(0);
    clock = 400;
    turn.step({
      kind: "tool",
      callId: "c1",
      command: "endue.calendar.week",
      provider: "endue.calendar",
      title: "Next week",
    });
    d.said.update(false);
    expect(turn.showing()).toBe(true);
    expect(times(shown(d.card()), long)).toBe(0);
    expect(shown(d.card())).toContain("You wrote “Plan next week”");
    // A typed line clears the words heard for the line before it.
    d.said.hearing("the last spoken line");
    d.said.began();
    d.said.update(false);
    expect(times(shown(d.card()), "the last spoken line")).toBe(0);
    d.said.dispose();
  });
});
