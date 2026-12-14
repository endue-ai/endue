/**
 * A reply that streams in, said by a voice that takes whole lines (ADR 0611): the desk's local
 * voice, the system voice or Web Speech. Sentences pushed while she speaks wait and are said
 * together once she is done, so each pause between lines is one synthesis, not one per sentence.
 * Pushes in the same moment go as one line. Such a voice cannot say when its sound starts, so each
 * line's beginning is reported, not exact, when it is handed over. Where the voice's lines can be
 * cut in on (`cuts`, ADR 0759), a cut ends the whole reply, and the words that cut her are passed on.
 */
import type { Speech, SpeechQueue } from "./talk-types";

export function queueOf(say: (text: string) => Speech | null, cuts = false): SpeechQueue {
  const waiting: string[] = [];
  const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
  const cutters: ((heard: string) => void)[] = [];
  let next = 0;
  let ended = false;
  let stopped = false;
  let current: Speech | null = null;
  let speaking = false;
  let scheduled = false;
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const settle = () => {
    if (stopped || (ended && !speaking && !waiting.length)) finish();
  };
  const run = () => {
    scheduled = false;
    if (speaking || stopped || !waiting.length) return settle();
    const index = next;
    const text = waiting.splice(0).join(" ");
    next += 1;
    speaking = true;
    for (const begin of begins) begin(index, text, false);
    current = say(text);
    current?.onCut?.((heard) => {
      for (const cut of cutters) cut(heard);
      queue.stop();
    });
    const over = () => {
      speaking = false;
      current = null;
      run();
    };
    if (current) void current.done.then(over, over);
    else over();
  };
  const soon = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(run);
  };
  const queue: SpeechQueue = {
    done,
    waitForEnd: true,
    push(sentence) {
      if (ended || stopped || !sentence.trim()) return;
      waiting.push(sentence.trim());
      soon();
    },
    end() {
      ended = true;
      soon();
    },
    stop() {
      stopped = true;
      waiting.length = 0;
      current?.stop();
      current = null;
      finish();
    },
    onBegin(listener) {
      begins.push(listener);
    },
    ...(cuts ? { onCut: (cut: (heard: string) => void) => cutters.push(cut) } : {}),
  };
  return queue;
}
