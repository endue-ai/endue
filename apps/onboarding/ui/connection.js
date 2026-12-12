// Offline in the middle of the first run: Eris says so and waits for the connection to come back.

/**
 * Reconnect once: her notice stays until the connection is back, then `resume`. Choosing a local
 * action aborts both the notice and the pending network action (the returned controller).
 */
export function waitForConnection(d, text, resume) {
  const wait = new AbortController();
  const notice = d.say(text, d.timeline.time, { stay: true });
  wait.signal.addEventListener("abort", () => d.drop(notice, d.timeline.time), { once: true });
  window.addEventListener(
    "online",
    () => {
      wait.abort();
      resume();
    },
    { once: true, signal: wait.signal },
  );
  return wait;
}
