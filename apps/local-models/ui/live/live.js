// The readings of the models in memory, for one page: its one sampler, its ring and what follows them
// (the panels, endue.local-models.status). Nothing here is ever written to disk, and closing frees it
// all (ADR 0413).
import { createAsk } from "./ask.js";
import { readMachine } from "./machine.js";
import { createFollower } from "./process.js";
import { createPrograms } from "./programs.js";
import { CLOCK } from "./reading.js";
import { createRing } from "./ring.js";
import { createSample, targetsOf } from "./sample.js";
import { createSampler, pageOf } from "./sampler.js";

/**
 * @typedef {import("./reading.js").Sample} Sample
 * @typedef {{
 *   get(key: string): Promise<unknown>,
 *   onChange(fn: (setting: { key: string, value: unknown }) => void): unknown,
 * }} Settings
 */

/** How often a dock with nothing being answered takes a sample. */
const IDLE_DOCK_MS = 5_000;

/** The seconds between samples: what the setting says when it is in its range, else its default. @param {unknown} value */
const secondsOf = (value) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 10 ? Number(value) : 1;

/** This computer's platform, as the page's browser says it. @returns {"mac" | "other"} */
const platformOf = () => {
  const nav = /** @type {Navigator & { userAgentData?: { platform?: string } }} */ (navigator);
  return /mac/i.test(nav.userAgentData?.platform ?? nav.platform) ? "mac" : "other";
};

/**
 * @param {import("../app.js").App} app
 * @param {{
 *   surface: "main" | "dock",
 *   messages: { t(id: string, params?: Record<string, string | number>): string },
 *   settings: Settings,
 *   clock?: import("./reading.js").Clock,
 *   page?: import("./sampler.js").Page,
 *   platform?: "mac" | "other",
 * }} options
 */
export function createLive(app, options) {
  const { S, sockets, store } = app;
  const { surface, messages, settings, clock = CLOCK } = options;
  const { page = pageOf(document), platform = platformOf() } = options;
  const programs = createPrograms({ bridge: store.bridge, procs: app.local.procs, clock });
  const ring = createRing(clock);
  const ask = createAsk({ sockets, clock });
  const sample = createSample({ app, ask, run: programs.run, clock, platform });
  const follow = createFollower({ run: programs.run, clock, platform });
  /** @type {Set<(sample: Sample) => void>} */
  const listeners = new Set();
  /** @type {Sample | undefined} */
  let latest;
  let seconds = 1;
  let closed = false;

  const answering = () => latest?.answering === true || S.get().generating !== null;
  const pace = () => (surface === "dock" && !answering() ? IDLE_DOCK_MS : seconds * 1000);
  const loaded = () => targetsOf(S.get()).flatMap((target) => target.models.map((m) => m.key));

  const sampler = createSampler({
    clock,
    page,
    pace,
    wanted: () => loaded().length > 0,
    async take(signal) {
      const taken = await sample(signal).catch(() => undefined);
      if (!taken || closed) return undefined;
      latest = taken;
      ring.add(taken);
      for (const listener of listeners) listener(taken);
      return taken;
    },
  });
  const off = S.on(["servers", "models", "engines", "generating"], sampler.plan);

  return {
    /** Read the setting, then take samples whenever there is something to read. */
    async start() {
      settings.onChange(({ key, value }) => {
        if (key !== "sample") return;
        seconds = secondsOf(value);
        sampler.plan();
      });
      seconds = secondsOf(await settings.get("sample").catch(() => undefined));
      if (!closed) sampler.start();
    },
    /** Stop, and free every reading. */
    close() {
      closed = true;
      off();
      sampler.close();
      listeners.clear();
      ring.clear();
      latest = undefined;
    },
    latest: () => latest,
    points: ring.points,
    busy: sampler.busy,
    /** Hear each sample as it ends. @param {(sample: Sample) => void} listener */
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Ask for the OS programs, then read again; only from a person's press. */
    async allow() {
      const granted = await programs.allow(messages.t("live.allowReason"));
      if (granted) sampler.soon();
      return granted;
    },
    platform,
    /**
     * One look for Measure, in sight or not: the computer's memory, with `conditions` its power and
     * heat too, and the memory of the process a server is.
     * @param {{ server?: Parameters<typeof follow>[0], conditions?: boolean }} what @param {AbortSignal} signal
     * @returns {Promise<import("./reading.js").Readings>}
     */
    async look({ server, conditions = false }, signal) {
      const [computer, memory] = await Promise.all([
        readMachine({
          run: programs.run,
          clock,
          platform,
          signal,
          only: conditions ? ["memory", "power", "thermal"] : ["memory"],
        }),
        server ? follow(server, signal) : undefined,
      ]);
      return memory ? { ...computer, memory } : computer;
    },
    /** Whether a model is answering now, here or for another app, in sight or not. */
    async answering() {
      if (S.get().generating !== null) return true;
      return loaded().length > 0 && (await sampler.ask())?.answering === true;
    },
    /**
     * The loaded models' readings: the newest sample when it is still the pace's, else one taken for
     * this, even while the page is out of sight. A missing reading says why in words.
     */
    async status() {
      if (!loaded().length) return { at: clock.now(), models: [] };
      const fresh = latest && clock.now() - latest.at < pace() ? latest : await sampler.ask();
      const keys = new Set(loaded());
      return {
        at: fresh?.at ?? clock.now(),
        models: (fresh?.models ?? [])
          .filter((model) => keys.has(model.key))
          .map((model) => ({
            ...model,
            readings: Object.fromEntries(
              Object.entries(model.readings).map(([name, reading]) => [
                name,
                "missing" in reading ? { missing: messages.t(reading.missing) } : reading,
              ]),
            ),
          })),
      };
    },
  };
}

/** @typedef {ReturnType<typeof createLive>} Live */
