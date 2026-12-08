// What a file's memory comes to with its load settings: what was measured here, or what is estimated,
// corrected by this computer's measurements.
import { fitOf } from "../memory.js";

/**
 * `bytes` is what it takes, and null when that was not read; `estimate` what is expected of it, for a
 * measured file before any correction, and `error` by how much the measurement differs from that, as
 * a share of it.
 * @typedef {{
 *   kind: "measured" | "stopped" | "estimated",
 *   fit: import("../memory.js").Fit,
 *   tooLarge: boolean,
 *   bytes: number | null,
 *   estimate: number,
 *   error: number | null,
 *   corrected: number,
 *   record?: import("./records.js").Record,
 * }} Verdict
 */

/**
 * @param {{
 *   need: number,
 *   record: import("./records.js").Record | undefined,
 *   correction: { factor: number, count: number },
 *   memory: import("../memory.js").Memory | undefined,
 * }} known
 * @returns {Verdict}
 */
export function verdictOf({ need, record, correction: { factor, count }, memory }) {
  const estimate = need * factor;
  const corrected = factor === 1 ? 0 : count;
  const expected = fitOf(estimate, memory);
  const tooLarge = expected === "too-big";
  if (!record)
    return {
      kind: "estimated",
      fit: expected,
      tooLarge,
      bytes: estimate,
      estimate,
      error: null,
      corrected,
    };
  const { peakBytes } = record.memory;
  if (record.outcome === "stopped")
    return {
      kind: "stopped",
      fit: "unknown",
      tooLarge,
      bytes: peakBytes,
      estimate,
      error: null,
      corrected,
      record,
    };
  const fit = peakBytes === null ? expected : fitOf(peakBytes, memory);
  return {
    kind: "measured",
    fit,
    tooLarge: fit === "too-big",
    bytes: peakBytes,
    estimate: record.estimateBytes,
    error: peakBytes === null ? null : peakBytes / record.estimateBytes - 1,
    corrected,
    record,
  };
}
