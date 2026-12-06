import { describe, expect, it, vi } from "vitest";
import { END_SILENCE_MS, levelOf, listen, nameFrom } from "../ui/hear.js";

describe("a name from what was said", () => {
  it("takes the name out of an English answer", () => {
    for (const said of [
      "Ada",
      "Ada.",
      "My name is Ada.",
      "I'm Ada",
      "Call me Ada please",
      "Hi, I'm Ada!",
    ]) {
      expect(nameFrom(said, "en"), said).toBe("Ada");
    }
    expect(nameFrom("Ada Lovelace", "en")).toBe("Ada Lovelace");
  });

  it("takes the name out of a Korean answer", () => {
    for (const said of [
      "동수",
      "동수예요",
      "저는 동수예요.",
      "제 이름은 김동수입니다",
      "동수라고 불러 주세요",
      "안녕하세요, 저는 동수예요",
    ]) {
      expect(nameFrom(said, "ko"), said).toMatch(/^(김)?동수$/);
    }
    // A name that ends like a word ending stays whole.
    expect(nameFrom("하야", "ko")).toBe("하야");
  });
});

it("turns a frame's level into the ring's 0 to 1", () => {
  expect(levelOf(-90)).toBe(0);
  expect(levelOf(-40)).toBe(0.5);
  expect(levelOf(-10)).toBe(1);
  expect(levelOf(Number.NaN)).toBe(0);
});

/** A bridge whose capture starts, whose events the test sends, and that records its calls. */
function bridge(start: () => Promise<{ captureId: string }>) {
  const listeners = new Set<(event: unknown) => void>();
  const calls: Array<[string, unknown]> = [];
  return {
    calls,
    send: (event: unknown) => {
      for (const listener of [...listeners]) listener(event);
    },
    listeners,
    call: vi.fn(async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === "audio.capture.start") return start();
      return {};
    }),
    onEvent(listener: (event: unknown) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const frame = (rmsDb: number) => ({ event: "audio.frame", data: { captureId: "c1", rmsDb } });
const heard = (text: string, final: boolean) => ({
  event: "audio.heard",
  data: { captureId: "c1", text, final },
});

describe("listening for one line", () => {
  it("asks the Mac's recogniser in the desk's language and answers with the final words", async () => {
    const b = bridge(async () => ({ captureId: "c1" }));
    let now = 0;
    const done = vi.fn();
    const words = vi.fn();
    const levels: number[] = [];
    const ear = await listen(
      b,
      "ko",
      { done, heard: words, level: (l) => levels.push(l) },
      () => now,
    );
    expect(ear).not.toBeNull();
    expect(b.calls[0]).toEqual([
      "audio.capture.start",
      { scope: { permission: "audio:capture" }, transcribe: { lang: "ko" } },
    ]);
    b.send(frame(-30));
    b.send(heard("저는", false));
    b.send(heard("저는 동수예요", false));
    expect(words).toHaveBeenLastCalledWith("저는 동수예요");
    // Quiet after speech ends the line: the capture stops, and its final words come.
    now = END_SILENCE_MS + 10;
    b.send(frame(-70));
    expect(b.calls.at(-1)?.[0]).toBe("audio.capture.stop");
    b.send(heard("저는 동수예요.", true));
    expect(done).toHaveBeenCalledWith("저는 동수예요.");
    // Once: what comes after is not heard.
    b.send({ event: "audio.ended", data: { captureId: "c1", reason: "stopped" } });
    expect(done).toHaveBeenCalledTimes(1);
    expect(b.listeners.size).toBe(0);
    expect(levels[0]).toBeGreaterThan(0.5);
  });

  it("ignores another capture's words and ends with what it heard when the capture ends", async () => {
    const b = bridge(async () => ({ captureId: "c1" }));
    const done = vi.fn();
    await listen(b, "en", { done });
    b.send({ event: "audio.heard", data: { captureId: "other", text: "nope", final: true } });
    b.send(heard("Ada", false));
    b.send({ event: "audio.ended", data: { captureId: "c1", reason: "device" } });
    expect(done).toHaveBeenCalledWith("Ada");
  });

  it("does not listen where nothing turns speech into words, and stop ends a capture", async () => {
    const none = bridge(async () => {
      throw Object.assign(new Error("no recogniser"), { code: "unsupported" });
    });
    expect(await listen(none, "ko", { done: vi.fn() })).toBeNull();
    expect(none.listeners.size).toBe(0);

    const b = bridge(async () => ({ captureId: "c1" }));
    const done = vi.fn();
    const ear = await listen(b, "en", { done });
    ear?.stop();
    expect(b.calls.at(-1)).toEqual([
      "audio.capture.stop",
      { captureId: "c1", scope: { permission: "audio:capture" } },
    ]);
    b.send(heard("late", true));
    expect(done).not.toHaveBeenCalled();
  });
});
