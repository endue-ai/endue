/** A telephone call in memory for the tests: the clock, the brain's moves, their words and the
 * person's answers are the test's; her lines are kept in order. */
import type { Language } from "@endue-ai/bridge";
import type { Errand } from "./errand";
import type { Line } from "./moves";
import { type End, Talk } from "./talk";

export const SODAM: Errand = {
  who: "소담",
  where: "을지로",
  number: "02-1234-5678",
  lang: "ko",
  want: "토요일 저녁 7시에 네 명 예약. 룸이면 좋다.",
  first: "토요일 저녁 7시, 네 명, 룸 있을까요?",
  booking: { date: "2026-12-26", time: "19:00", people: 4, name: "이하늘" },
  title: "연말 모임",
  tell: ["예약자 이름: 이하늘"],
};
/** Thursday, 14:24 on the tests' clock. */
export const NOW = new Date(2026, 11, 24, 14, 24).getTime();

export const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

export class Clock {
  now = 0;
  #timers: { at: number; run: () => void }[] = [];

  after = (ms: number, run: () => void): (() => void) => {
    const timer = { at: this.now + ms, run };
    this.#timers.push(timer);
    return () => {
      this.#timers = this.#timers.filter((t) => t !== timer);
    };
  };

  async pass(ms: number): Promise<void> {
    const until = this.now + ms;
    for (;;) {
      await flush();
      const next = this.#timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.now = next.at;
      this.#timers = this.#timers.filter((t) => t !== next);
      next.run();
    }
    this.now = until;
    await flush();
  }
}

export class Phone {
  readonly clock = new Clock();
  readonly prompts: string[] = [];
  /** The brain's next moves: a value, or a function that decides when it answers. */
  readonly moves: (Record<string, unknown> | undefined | (() => Promise<unknown>))[] = [];
  readonly asked: { question: string; choices: string[] }[] = [];
  readonly settled: End[] = [];
  dropped = 0;
  lines: readonly Line[] = [];
  end: End | undefined;
  readonly talk: Talk;
  #answer: ((line: string) => void) | undefined;
  #n = 0;
  /** How long a line of hers takes. */
  saying = 0;
  mute = false;

  constructor(errand: Errand = SODAM, lang: Language = "ko") {
    this.talk = new Talk(
      {
        lang: () => lang,
        now: () => ({ text: "2026-12-24T14:24 (Thursday)", ms: NOW }),
        say: () =>
          new Promise((resolve) => {
            if (this.saying) this.clock.after(this.saying, () => resolve(!this.mute));
            else resolve(!this.mute);
          }),
        ask: async ({ prompt }) => {
          this.prompts.push(prompt(32_000));
          const move = this.moves.shift();
          const value = typeof move === "function" ? await move() : move;
          return { value: value as Record<string, unknown> | undefined, text: "" };
        },
        person: (question, choices) => {
          this.asked.push({ question, choices });
          return {
            answer: new Promise((resolve) => {
              this.#answer = resolve;
            }),
            drop: () => {
              this.dropped += 1;
            },
          };
        },
        after: this.clock.after,
        shown: (lines) => {
          this.lines = lines.map((line) => ({ ...line }));
        },
        settled: (end) => void this.settled.push(end),
      },
      errand,
    );
    void this.talk.run().then((end) => {
      this.end = end;
    });
  }

  /** They say `text`, and stop. */
  async they(text: string): Promise<void> {
    this.talk.heard(this.#n++, text, true);
    await this.clock.pass(600);
  }

  /** The brain's next move is thought about until the returned function gives it. */
  later(): (value: unknown) => void {
    let give: (value: unknown) => void = () => {};
    const value = new Promise((resolve) => {
      give = resolve;
    });
    this.moves.push(() => value);
    return (move) => give(move);
  }

  async answer(line: string): Promise<void> {
    this.#answer?.(line);
    await this.clock.pass(100);
  }

  /** What she said, in order. */
  get hers(): string[] {
    return this.lines.filter((l) => l.mine).map((l) => l.text);
  }
}
