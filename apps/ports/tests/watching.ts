// What the watch tests share: watches as the setting holds them, and how to read what was told.
import { type Computer, computer, mount, START, type Window } from "./harness";

/** A watch as `endue.ports.watches` holds it, switched on. */
export const WATCH = {
  port: (port: number) => ({ id: `port-${port}`, kind: "port", port, on: true }),
  project: (project: string) => ({ id: `project-${project}`, kind: "project", project, on: true }),
  network: () => ({ id: "network", kind: "network", on: true }),
  age: (minutes = 30) => ({ id: "left-age", kind: "left", minutes, on: true }),
  memory: (megabytes = 500) => ({ id: "left-memory", kind: "left", megabytes, on: true }),
};

/** The window out of sight with these watches on. */
export const watching = (watches: object[], machine: Computer = computer(), more = {}) =>
  mount({ computer: machine, hidden: true, settings: { watches }, ...more });

/** When each sample started, from the first, in seconds. */
export const seconds = (window: Window) => window.samples().map((at) => at / 1000);

/** When `port` alone was read, in milliseconds from the start. */
export const reads = (window: Window, port: number) =>
  window.spawned.filter(({ read }) => read === `lsof port ${port}`).map(({ at }) => at - START);

/** Every notice, as its title and body. */
export const told = (window: Window) =>
  window.notices.map(({ title, body = "" }) => ({ title, body }));

/** A quarter of a minute, as background samples come by default. */
export const QUARTER = 15_000;
