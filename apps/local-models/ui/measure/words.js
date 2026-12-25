// What Measure says, in the desk's language.
import { worded } from "@endue-ai/ui";
import { valueText } from "../live/words.js";
import { Said, said } from "../say.js";
import { Failed } from "./run.js";

/**
 * @typedef {import("../live/words.js").Messages} Messages
 * @typedef {import("./records.js").Record} Record
 * @typedef {import("./verdict.js").Verdict} Verdict
 */

/** The speeds a record is known by: the generation of a short prompt, and the reading of a long one. @param {Record} record */
export const speedsOf = ({ prompts }) => ({
  generation: prompts[0]?.generationPerSecond ?? null,
  prompt: prompts.at(-1)?.promptPerSecond ?? null,
});

/** @param {Messages} messages */
export function wordsOf(messages) {
  const t = messages.t.bind(messages);
  const bytes = (/** @type {number} */ value) => valueText(messages, value, "bytes");
  const speed = (/** @type {number | null} */ value) =>
    value === null ? "—" : valueText(messages, value, "tokens/s");

  /** "Stopped: memory ran short at 11.5 GB". @param {Record} record */
  const stopped = ({ memory: { peakBytes } }) =>
    peakBytes === null
      ? t("measure.stopped")
      : t("measure.stoppedAt", { memory: bytes(peakBytes) });

  return {
    t,
    bytes,
    speed,
    stopped,
    date: (/** @type {string} */ at) =>
      new Intl.DateTimeFormat(messages.language(), {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(at)),

    /** A run's result in one sentence. @param {Record} record */
    result(record) {
      if (record.outcome === "stopped") return stopped(record);
      const { peakBytes } = record.memory;
      const rate = speed(speedsOf(record).generation);
      return peakBytes === null
        ? t("measure.measuredSpeed", { speed: rate })
        : t("measure.measured", { speed: rate, memory: bytes(peakBytes) });
    },

    /** The estimate, with how far off it was or what corrects it. @param {Verdict} verdict */
    estimate({ kind, estimate, error, corrected }) {
      const memory = bytes(estimate);
      if (error !== null) {
        const percent = new Intl.NumberFormat(messages.language(), {
          style: "percent",
          signDisplay: "exceptZero",
        }).format(error);
        return t("measure.estimatedError", { memory, percent });
      }
      return corrected && kind !== "measured"
        ? `${t("measure.corrected", { count: corrected })}: ${memory}`
        : t("measure.estimated", { memory });
    },

    /**
     * What ended a run without a record, as the error to throw on: its message says it in words, and
     * the engine's or the system's own stay with it as its cause.
     * @param {unknown} error
     */
    failure(error) {
      if (!(error instanceof Failed))
        return worded(t("measure.error.failed"), error instanceof Said ? said(error) : error);
      if (error.reason === "short") return new Error(t("measure.error.short"));
      if (error.reason === "unloaded") return new Error(t("measure.error.unloaded"));
      return worded(t("measure.error.engine"), error.cause);
    },

    /** Where a run is. @param {import("../state.js").Measuring} measuring */
    step({ step, prompt, repeat = 1, of = 1 }) {
      if (step === "check") return t("measure.step.check");
      if (step === "ask") return t("measure.step.ask");
      if (step === "load") return t("measure.step.load");
      if (step === "unload") return t("measure.step.unload");
      return prompt === "short"
        ? t("measure.step.short", { repeat, of })
        : t("measure.step.long", { repeat, of });
    },
  };
}

/** @typedef {ReturnType<typeof wordsOf>} Words */
