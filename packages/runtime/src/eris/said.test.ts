// @vitest-environment jsdom
// Her words on the desk can be read whole and found again (#161 findings 6 and 12, #158 finding
// 14): the card stays inside the desk wherever she floats, a long line is kept as text, and her
// last lines come back on "Show what Eris said".
import { describe, expect, it } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { prose } from "./prose";
import { isLong, mountSaid, placeSaid, SAID } from "./said";
import { REFUSED_LINES } from "./talk";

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

  it("reads as a person reads it: lines, bullets, bold and code, never markup", () => {
    const blocks = prose(
      document,
      "# Plan\n\n- **one** thing\n- `two`\n\n<img src=x onerror=alert(1)>",
    );
    expect(blocks.map((b) => b.textContent)).toEqual([
      "Plan",
      "• one thing• two",
      "<img src=x onerror=alert(1)>",
    ]);
    expect(blocks[1]?.querySelector("strong")?.textContent).toBe("one");
    expect(blocks[1]?.querySelector("code")?.textContent).toBe("two");
    expect(blocks[1]?.querySelectorAll("br")).toHaveLength(1);
    expect(document.querySelectorAll("img")).toHaveLength(0);
  });
});

describe("her card", () => {
  function desk() {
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
    const said = mountSaid(document.body, ctx, soul);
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
    // Both are in her last lines, with their marks in words.
    d.commands.get(SAID)?.();
    expect(d.text()).toContain("“Restart”? Say “yes” or “cancel”. · Waiting for your answer");
    expect(d.text()).toContain("“Restart” · Done");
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

  it("keeps a long line until the person closes it, and brings her last lines back", () => {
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
    d.commands.get(SAID)?.();
    d.said.update(false);
    expect(d.card()?.hidden).toBe(false);
    expect(
      [...(d.card()?.querySelectorAll(".eris-said-text p") ?? [])].map((p) => p.textContent),
    ).toEqual([long, "Short."]);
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
});
