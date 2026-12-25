// The clock and the canvas the tests move and read: nothing runs or draws but what a test asks.

/** A clock whose timers run only when the test moves it. */
export function fakeClock(start: number) {
  let now = start;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout(fn: () => void, ms: number) {
      timers.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimeout(id: number) {
      timers.delete(id);
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].fn();
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

/** A canvas's 2D context that only writes down what is drawn. */
export function recorder() {
  const calls: Array<[name: string, ...args: unknown[]]> = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(target, name: string) {
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push([name, ...args]);
        return name === "measureText" ? { width: String(args[0]).length * 6 } : undefined;
      };
    },
  });
  const count = (name: string) => calls.filter(([called]) => called === name).length;
  return { context, calls, count, paints: () => count("clearRect") };
}
