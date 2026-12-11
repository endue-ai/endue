// What the stop tests share: a process that started two more, and how to read a review.
import { alone, listening, type Window, withMore } from "./harness";

/** When `listening` and `alone` say their processes started, as the table reads it. */
export const STARTED = "2026-11-29T08:00:00";

/** The fixture's Mac with a server (900) that started a worker (901) that started a watcher (902). */
export const family = () =>
  withMore(
    listening(900, [4000], { command: "node serve.js" }),
    listening(901, [4001], { ppid: 900, command: "node worker.js" }),
    alone(902, { ppid: 901, command: "esbuild --watch" }),
  );

/** What a review says will happen: who gets the signal with their ports, and the ports then free. */
export const plan = (window: Window) => {
  const review = window.app.stops.review;
  if (!review) throw new Error("no review is open");
  const entries = review.entries.map(({ pid, ports, way }) => ({ pid, ports, way }));
  return { entries, free: review.free };
};

/** The commands the app asked of their owners. */
export const owned = (window: Window) =>
  window.asked
    .filter(({ id }) => /stop$|interrupt$|terminal\.(new|send)$/.test(id))
    .map(({ id, args }) => ({ id, args }));

/** The filled buttons of the review that show. */
export const filled = () =>
  [...document.querySelectorAll<HTMLElement>("#stop .desk-btn-primary, #stop .desk-btn-danger")]
    .filter((button) => !button.hidden && !button.closest("[hidden]"))
    .map((button) => button.textContent);

/** The words of the buttons of the review that show. */
export const buttons = () =>
  [...document.querySelectorAll<HTMLElement>("#stop button")]
    .filter((button) => !button.hidden && !button.closest("[hidden]"))
    .map((button) => button.textContent);
