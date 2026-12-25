/**
 * Whether Listening hears, as her island says it (`ear-state.ts`): off while it is off; hearing
 * while the desk has a microphone open; deaf only once none was open for a while, since her ear
 * changes hands at the edges of a turn. An app's own capture and an app's sound for subtitles are
 * no ear of hers, and a desk that cannot tell which microphones are open is taken at its switch.
 */
import { describe, expect, test } from "vitest";
import type { CaptureInForce } from "../bridge/types";
import { ManualClock } from "../clock";
import { Store, sampleState } from "../shell/state";
import { STEADY_MS, watchEar } from "./ear-state";

const mic = (over: Partial<CaptureInForce> = {}): CaptureInForce => ({
  captureId: "c1",
  caller: "desk",
  ...over,
});

function setup(options: { listening?: boolean; audio?: Record<string, unknown> } = {}) {
  const store = new Store({ ...sampleState("en", 0), listening: options.listening ?? false });
  const ticker = new ManualClock();
  let tell: (captures: readonly CaptureInForce[]) => void = () => {};
  let gone = 0;
  const audio = options.audio ?? {
    capture: () => {},
    wake: () => {},
    captures: (listener: typeof tell) => {
      tell = listener;
      return () => {
        gone += 1;
      };
    },
  };
  const changes: string[] = [];
  const ear = watchEar({ store, ticker, bridge: { audio } } as never, () =>
    changes.push(ear.now()),
  );
  return {
    ear,
    ticker,
    changes,
    listen: (listening: boolean) => store.set({ listening }),
    captures: (...list: CaptureInForce[]) => tell(list),
    gone: () => gone,
  };
}

describe("whether Listening hears", () => {
  test("off says off, whatever microphone is open", () => {
    const { ear, captures, changes } = setup();
    captures(mic());
    expect(ear.now()).toBe("off");
    expect(changes).toEqual([]);
  });

  test("on, it hears while the desk has a microphone open, and is deaf a while after none is", () => {
    const { ear, listen, captures, ticker, changes } = setup();
    listen(true);
    // Just turned on: its microphone takes a moment to open.
    expect(ear.now()).toBe("hearing");
    captures(mic());
    ticker.advance(STEADY_MS * 10);
    expect(ear.now()).toBe("hearing");
    captures();
    ticker.advance(STEADY_MS - 1);
    expect(ear.now()).toBe("hearing");
    ticker.advance(1);
    expect(ear.now()).toBe("deaf");
    // Plugged in again: it hears at once.
    captures(mic({ captureId: "c2" }));
    expect(ear.now()).toBe("hearing");
    expect(changes).toEqual(["hearing", "deaf", "hearing"]);
  });

  test("a gap as a turn starts or ends is no deafness, however many there are", () => {
    const { ear, captures, ticker, changes } = setup({ listening: true });
    for (let i = 0; i < 20; i++) {
      captures(mic({ captureId: `c${i}` }));
      ticker.advance(1000);
      captures();
      ticker.advance(STEADY_MS - 1);
    }
    expect(ear.now()).toBe("hearing");
    expect(changes).toEqual([]);
  });

  test("a microphone never opened, as when it was refused, is deaf", () => {
    const { ear, ticker, captures } = setup({ listening: true });
    ticker.advance(STEADY_MS);
    expect(ear.now()).toBe("deaf");
    // Told of nothing again and again: still deaf, not hearing for another while.
    captures();
    captures();
    expect(ear.now()).toBe("deaf");
  });

  test("an app's recording and an app's sound for subtitles are no ear of hers", () => {
    const { ear, captures, ticker } = setup({ listening: true });
    captures(mic({ caller: "endue.files" }), mic({ captureId: "c2", source: "app" }));
    ticker.advance(STEADY_MS);
    expect(ear.now()).toBe("deaf");
    captures(mic({ caller: "endue.files" }), mic({ captureId: "c3", source: "microphone" }));
    expect(ear.now()).toBe("hearing");
  });

  test("turned off while deaf it is off, and on again it has its moment anew", () => {
    const { ear, listen, ticker } = setup({ listening: true });
    ticker.advance(STEADY_MS);
    listen(false);
    expect(ear.now()).toBe("off");
    listen(true);
    expect(ear.now()).toBe("hearing");
    ticker.advance(STEADY_MS);
    expect(ear.now()).toBe("deaf");
  });

  test("a desk that cannot tell its microphones, or wakes by no engine, is taken at its switch", () => {
    for (const audio of [{}, { captures: () => () => {} }, { capture: () => {}, wake: () => {} }]) {
      const { ear, ticker } = setup({ listening: true, audio });
      ticker.advance(STEADY_MS * 5);
      expect(ear.now()).toBe("hearing");
    }
  });

  test("let go, it says nothing more", () => {
    const { ear, ticker, changes, gone } = setup({ listening: true });
    ear.dispose();
    ticker.advance(STEADY_MS * 2);
    expect(changes).toEqual([]);
    expect(gone()).toBe(1);
  });
});
