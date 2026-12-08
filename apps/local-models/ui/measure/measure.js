// Measure: one run at a time of a file of the library, asked about first when something speaks against
// it, and the records of every run, which say what a file takes and correct what others are estimated
// to take (ADR 0450).
import { CLOCK, REASONS } from "../live/reading.js";
import { confirm } from "./confirm.js";
import { identityOf, sameFile, settingsOf } from "./identity.js";
import { correctionOf, createRecords, newestOf, rowsOf } from "./records.js";
import { ENGINE, runModel } from "./run.js";
import { verdictOf } from "./verdict.js";
import { valueIn } from "./watch.js";
import { wordsOf } from "./words.js";

/**
 * @typedef {import("../app.js").App} App
 * @typedef {import("../library.js").LocalModel} LocalModel
 * @typedef {import("../engine.js").LoadConfig} LoadConfig
 * @typedef {import("./identity.js").Identity} Identity
 */

/**
 * @param {App} app
 * @param {{
 *   live: import("../live/live.js").Live,
 *   messages: import("../live/words.js").Messages,
 *   clock?: import("../live/reading.js").Clock,
 *   show?: () => void,
 * }} options `show` brings the window in front, for a question.
 */
export function createMeasure(app, { live, messages, clock = CLOCK, show }) {
  const { S, sockets, store, local } = app;
  const records = createRecords(store);
  const words = wordsOf(messages);
  const { t } = words;
  /** Each file of the library, as it was when it was found. @type {WeakMap<LocalModel, Promise<Identity | undefined>>} */
  const found = new WeakMap();
  /** @type {WeakMap<LocalModel, Identity>} */
  const known = new WeakMap();
  /** @type {{ stop: AbortController, ended: Promise<unknown> } | undefined} */
  let current;
  let allowed = false;
  let identified = Promise.resolve();

  /** @param {LocalModel} m */
  function identify(m) {
    const identity =
      found.get(m) ??
      identityOf(store.bridge, m).then(
        (of) => {
          known.set(m, of);
          return of;
        },
        () => undefined,
      );
    found.set(m, identity);
    return identity;
  }

  /** Read the header of each file whose size and time a record has, so that its record is found. */
  function look() {
    const { local: files, measurements } = S.get();
    const alike = files.filter(
      (m) =>
        !found.has(m) &&
        measurements.some(
          ({ model }) => model.size === m.size && model.modified === (m.modified ?? null),
        ),
    );
    if (!alike.length) return identified;
    identified = Promise.all([identified, ...alike.map(identify)]).then(() =>
      S.touch("measurements"),
    );
    return identified;
  }
  const off = S.on(["local", "measurements"], () => void look());
  messages.onChange(() => S.touch("measurements"));

  /** Read what is kept. */
  async function refresh() {
    S.set({ measurements: await records.read() });
    await look();
  }

  const correction = () => correctionOf(S.get().measurements, ENGINE);

  /** @param {LocalModel} m @param {LoadConfig} [config] */
  function verdict(m, config = local.configFor(m)) {
    const { measurements, memory } = S.get();
    const file = known.get(m);
    return verdictOf({
      need: local.fitFor(m, config).need,
      record: file && newestOf(measurements, file, settingsOf(config)),
      correction: correction(),
      memory,
    });
  }

  /** The file as it is now. @param {string} path */
  async function again(path) {
    await local.scan();
    const model = S.get().local.find((m) => m.path === path);
    const file = model && (await identify(model));
    return model && file ? { model, file } : undefined;
  }

  /** What speaks against a run now, in words. @param {LocalModel} m @param {LoadConfig} config @param {boolean} press @param {AbortSignal} signal */
  async function reasonsFor(m, config, press, signal) {
    let readings = await live.look({ conditions: true }, signal);
    const refused = Object.values(readings).some(
      (r) => "missing" in r && r.missing === REASONS.permission,
    );
    if (press && refused && !allowed) {
      allowed = true;
      if (await live.allow()) readings = await live.look({ conditions: true }, signal);
    }
    const power = valueIn(readings.power);
    return [
      power === "battery" || power === "ups" ? t("measure.reason.battery") : "",
      (await live.answering()) ? t("measure.reason.answering") : "",
      verdict(m, config).tooLarge ? t("measure.reason.large") : "",
    ].filter(Boolean);
  }

  /** @param {LocalModel} m @param {LoadConfig} config @param {boolean} press @param {AbortSignal} signal */
  async function attempt(m, config, press, signal) {
    const { path, name } = m;
    const step = (/** @type {Omit<import("../state.js").Measuring, "path" | "name">} */ at) =>
      S.set({ measuring: { path, name, ...at } });
    const reasons = await reasonsFor(m, config, press, signal);
    if (signal.aborted) return undefined;
    if (reasons.length) {
      step({ step: "ask" });
      show?.();
      const title = t("measure.ask", { name });
      const [yes, no] = [t("measure.yes"), t("measure.no")];
      if (!(await confirm({ title, reasons, yes, no }, signal))) return undefined;
    }
    step({ step: "load" });
    // Cold: one that is loaded is ejected first.
    const loaded = local.instanceOf(path);
    if (loaded) await local.eject(loaded.id);
    const before = await again(path);
    if (signal.aborted) return undefined;
    if (!before) throw new Error(t("measure.error.file"));
    const { model, file } = before;
    const { engine, procs } = local;
    const record = await runModel(
      { engine, procs, sockets, live, clock },
      { model, config, estimateBytes: local.fitFor(model, config).need, signal, onStep: step },
    );
    if (!record) return undefined;
    const after = await again(path);
    if (!after || !sameFile(file, after.file)) throw new Error(t("measure.error.changed"));
    const quant = model.info?.quant ?? null;
    await records.keep(
      { name: model.name, file: model.file, quant, ...file },
      settingsOf(config),
      record,
    );
    await refresh();
    return { record, text: words.result(record) };
  }

  /**
   * Measure a file with its load settings. Answers the record and what it comes to in a sentence, or
   * undefined when the person said no or stopped it; rejects with what else ended it. `press`: a person
   * pressed for it, and may be asked for the programs that read the computer.
   * @param {LocalModel} m @param {LoadConfig} [config] @param {{ press?: boolean }} [o]
   */
  async function run(m, config = local.configFor(m), { press = false } = {}) {
    const { measuring } = S.get();
    if (measuring) throw new Error(t("measure.busy", { name: measuring.name }));
    S.set({ measuring: { path: m.path, name: m.name, step: "check" }, measureError: null });
    const stop = new AbortController();
    const result = attempt(m, config, press, stop.signal).catch((error) => {
      throw new Error(words.failure(error), { cause: error });
    });
    current = { stop, ended: result.catch(() => {}) };
    try {
      return await result;
    } finally {
      current = undefined;
      S.set({ measuring: null });
    }
  }

  /** End the run, if there is one; resolves once its model is unloaded. */
  async function stop() {
    current?.stop.abort();
    await current?.ended;
  }

  return {
    words,
    correction,
    verdict,
    refresh,
    start: refresh,
    /** Every record, newest first, or one file's. @param {LocalModel} [m] */
    rows(m) {
      const file = m && known.get(m);
      return rowsOf(S.get().measurements)
        .filter(({ model }) => !m || (file && sameFile(model, file)))
        .map(({ model: { name, file, quant }, settings, record }) => ({
          name,
          file,
          quant,
          settings,
          record,
        }));
    },
    /** Once every file in the library that may have a record is looked at. */
    ready: () => look(),
    run,
    stop,
    /** Measure because a person pressed for it; what ends it is shown to them. @param {LocalModel} m @param {LoadConfig} config */
    async begin(m, config) {
      try {
        const result = await run(m, config, { press: true });
        if (result)
          app.toast(
            `${m.name}: ${result.text}`,
            result.record.outcome === "done" ? "success" : "error",
          );
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        S.set({ measureError: { path: m.path, text } });
      }
    },
    /** Say that a file cannot be used while it is measured. */
    sayBusy() {
      const { measuring } = S.get();
      if (measuring) app.toast(t("measure.busy", { name: measuring.name }));
    },
    async close() {
      off();
      await stop();
    },
  };
}

/** @typedef {ReturnType<typeof createMeasure>} Measure */
