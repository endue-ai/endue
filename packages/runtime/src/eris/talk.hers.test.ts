/**
 * Tests of ADR 0853: her ear for a spoken turn hears no line of hers as the person's. A line she
 * says outside the turn while she listens ("이 컴퓨터에서 제가 할 수 있는 일이에요…"), and the end of
 * her own answer still in the room as she listens again, are left out; what the person says after
 * is the line she answers.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { ECHO_TAIL_MS, VOICE_TAIL_MS } from "./sounding";
import { type Ear, type Opened, Talk, type TalkDeps } from "./talk";
import type { HerVoice, Kept } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** The test's clock, which every microphone reads as the desk's frames move it. */
const clock = { now: 0 };

/**
 * A microphone that hears each of `script`'s words from its time on (ms after it opened), and is
 * loud for 400 ms from each; it runs from when it is first read, as a capture does.
 */
function mic(script: [number, string][], echoed = false): Ear {
  let opened = -1;
  const since = () => {
    if (opened < 0) opened = clock.now;
    return clock.now - opened;
  };
  const words = () => {
    const at = since();
    return script
      .filter(([w]) => at >= w)
      .map(([, w]) => w)
      .join(" ");
  };
  return {
    live: true,
    words: true,
    bands: () => {
      const at = since();
      return script.some(([w]) => at >= w && at < w + 400) ? LOUD : SILENT;
    },
    interim: words,
    close: async () => words(),
    ...(echoed ? { echoed: true } : {}),
  };
}

function desk(
  ears: Opened[],
  sounding: (now: number) => boolean,
  kept?: Kept,
  her?: (now: number) => HerVoice,
) {
  const asked: string[] = [];
  let opened = 0;
  let now = 0;
  const deps: TalkDeps = {
    lang: () => "ko",
    openEar: async () => ears[opened++] ?? "none",
    answer: async (text) => {
      asked.push(text);
      return { text: "오늘은 회의가 세 개 있어요." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: () => null,
    setState: () => {},
    hush: () => {},
    sounding: () => sounding(now),
    ...(kept ? { kept } : {}),
    ...(her
      ? { herVoice: { playing: () => her(now).playing(), said: () => her(now).said() } }
      : {}),
  };
  const talk = new Talk(deps);
  clock.now = 0;
  const run = async (until: number) => {
    for (; now <= until; now += 50) {
      clock.now = now;
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, asked, opened: () => opened, now: () => now };
}

describe("her own voice in her ear", () => {
  test("a line of hers said while she listens is not the person's line", async () => {
    const t = desk(
      [
        mic([
          [100, "이 컴퓨터에서"],
          [400, "제가 할 수 있는 일이에요"],
          [900, "지금 할 수 있는 일"],
          [2400, "메일"],
          [2600, "확인해줘"],
        ]),
      ],
      // What she can do here, said aloud from 50 ms to 1200 ms.
      (now) => now >= 50 && now < 1200 + VOICE_TAIL_MS,
    );
    t.talk.toggle(0);
    await t.run(6000);
    expect(t.asked).toEqual(["메일 확인해줘"]);
  });

  test("the end of her answer, as she listens again, is no line", async () => {
    let again = -1;
    const kept = { on: () => true, end: () => {}, ends: () => false } satisfies Kept;
    const t = desk(
      [
        mic([
          [100, "오늘"],
          [300, "일정 알려줘"],
        ]),
        // Her last words, still in the room as the next listen opens, then silence.
        mic([[50, "있어요"]]),
        mic([
          [200, "내일"],
          [400, "일정은"],
        ]),
      ],
      (now) => {
        if (again < 0 && t.opened() === 2) again = now;
        return again >= 0 && t.opened() === 2 && now < again + VOICE_TAIL_MS;
      },
      kept,
    );
    t.talk.toggle(0);
    await t.run(30_000);
    expect(t.asked).toEqual(["오늘 일정 알려줘", "내일 일정은"]);
  });

  test("an ear with her voice taken out hears the person right after her line (ADR 0877)", async () => {
    // Her answer sounds from 50 ms to 1200 ms; the person answers 200 ms after it, inside the long
    // tail, and the canceller left her last word in the room just past the short one.
    const said = "오늘은 회의가 세 개 있어요.";
    const script: [number, string][] = [
      [1360, "있어요"],
      [1400, "응"],
      [1600, "메일"],
      [1800, "확인해줘"],
    ];
    const sounding = (now: number) => now >= 50 && now < 1200 + VOICE_TAIL_MS;
    const her = (now: number): HerVoice => ({
      playing: () => now >= 50 && now < 1200 + ECHO_TAIL_MS,
      said: () => said,
    });
    const echoed = desk([mic(script, true)], sounding, undefined, her);
    echoed.talk.toggle(0);
    await echoed.run(6000);
    expect(echoed.asked).toEqual(["응 메일 확인해줘"]);

    // The same room heard plain loses the person's first words to the long tail.
    const plain = desk([mic(script)], sounding, undefined, her);
    plain.talk.toggle(0);
    await plain.run(6000);
    expect(plain.asked).toEqual(["확인해줘"]);
  });
});
