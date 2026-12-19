/**
 * Acceptance test of #1271 (ADR 0611): a scripted turn's first sound comes within 1 s of the
 * person's last word, the pause that ends the line included. The script: a complete line, a brain
 * whose first sentence streams in 250 ms, and a voice that sounds 200 ms after it is handed one.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, type Reply, Talk } from "./talk";
import type { Measured, SpeechQueue } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const BUDGET_MS = 1000;
const SYNTHESIS_MS = 200;
const FIRST_SENTENCE_MS = 250;

describe("the time to her first sound", () => {
  test.each(["내일 아침 일정 알려줘", "내일 아침 일정"])(
    "first sound within 1 s for %s",
    async (line) => {
      let now = 0;
      const due: { at: number; run: () => void }[] = [];
      const later = (ms: number, run: () => void) => due.push({ at: now + ms, run });
      const sounded: number[] = [];
      const measured: Measured[] = [];
      const ear: Ear = {
        live: true,
        words: true,
        bands: (at) => (at < 1000 ? LOUD : SILENT),
        interim: () => line,
        close: async () => line,
      };
      const queue = (): SpeechQueue => {
        const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
        let index = 0;
        let end: () => void = () => {};
        const done = new Promise<void>((resolve) => {
          end = resolve;
        });
        return {
          done,
          push: (text) => {
            const i = index++;
            later(SYNTHESIS_MS, () => {
              sounded.push(now);
              for (const begin of begins) begin(i, text, true);
            });
          },
          end: () => later(SYNTHESIS_MS + 10, end),
          stop: () => end(),
          onBegin: (begin) => begins.push(begin),
        };
      };
      const talk = new Talk({
        lang: () => "ko",
        openEar: async () => ear,
        answer: (_line, soFar) =>
          new Promise<Reply>((resolve) => {
            later(FIRST_SENTENCE_MS, () => soFar?.("내일은 아홉 시에 회의가 있어요. 그"));
            later(1500, () =>
              resolve({ text: "내일은 아홉 시에 회의가 있어요. 그다음은 비어 있어요." }),
            );
          }),
        hearing: () => {},
        typeInstead: () => {},
        failed: () => {},
        line: () => now,
        voice: () => null,
        voiceQueue: queue,
        ack: () => null,
        measured: (run) => measured.push(run),
        setState: () => {},
        hush: () => {},
      });
      talk.toggle(0);
      for (; now <= 6000; now += 10) {
        for (const d of due.splice(0)) {
          if (d.at <= now) d.run();
          else due.push(d);
        }
        talk.update(now);
        await flush();
      }
      // The last frame heard as speech: the person's last word.
      const last = 990;
      expect(sounded.length).toBeGreaterThan(0);
      expect((sounded[0] ?? Infinity) - last).toBeLessThanOrEqual(BUDGET_MS);
      expect(measured).toEqual([{ answer: (sounded[0] ?? 0) - last, approximate: false }]);
      expect(talk.phase).toBe("off");
    },
  );
});
