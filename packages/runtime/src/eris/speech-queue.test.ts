// A streamed reply said by a voice that takes whole lines (#1271, ADR 0611).
import { describe, expect, it, vi } from "vitest";
import { queueOf } from "./speech-queue";
import type { Speech } from "./talk-types";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A voice whose lines the test ends by hand. */
function voice() {
  const said: { text: string; end(): void; stop: ReturnType<typeof vi.fn> }[] = [];
  const say = (text: string): Speech => {
    let end: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    const stop = vi.fn(() => end());
    said.push({ text, end: () => end(), stop });
    return { done, stop };
  };
  return { say, said };
}

describe("a queue over a line voice", () => {
  it("says pushed sentences in order, then ends", async () => {
    const v = voice();
    const queue = queueOf(v.say);
    const begins: [number, string, boolean][] = [];
    queue.onBegin?.((i, text, exact) => begins.push([i, text, exact]));
    queue.push("첫 문장입니다.");
    await flush();
    expect(v.said.map((s) => s.text)).toEqual(["첫 문장입니다."]);
    // Sentences that come while she speaks wait, then go as one line.
    queue.push("둘째 문장.");
    queue.push("셋째 문장.");
    await flush();
    expect(v.said).toHaveLength(1);
    v.said[0]?.end();
    await flush();
    expect(v.said.map((s) => s.text)).toEqual(["첫 문장입니다.", "둘째 문장. 셋째 문장."]);
    let ended = false;
    void queue.done.then(() => {
      ended = true;
    });
    queue.end();
    await flush();
    expect(ended).toBe(false);
    v.said[1]?.end();
    await flush();
    expect(ended).toBe(true);
    expect(begins).toEqual([
      [0, "첫 문장입니다.", false],
      [1, "둘째 문장. 셋째 문장.", false],
    ]);
  });

  it("a stop ends it at once and says nothing more", async () => {
    const v = voice();
    const queue = queueOf(v.say);
    queue.push("하나.");
    await flush();
    queue.push("둘.");
    queue.stop();
    await queue.done;
    expect(v.said[0]?.stop).toHaveBeenCalled();
    await flush();
    expect(v.said).toHaveLength(1);
  });

  it("without a voice it ends once the reply does", async () => {
    const queue = queueOf(() => null);
    queue.push("하나.");
    queue.end();
    await expect(queue.done).resolves.toBeUndefined();
  });
});
