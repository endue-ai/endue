// What the page says, in the desk's language: the app, the view and its parts read it here.
import { Problem } from "./said.js";

/**
 * @typedef {import("./detect.js").Format} Format
 * @typedef {import("./said.js").Said} Said
 * @typedef {"reading" | "opening" | "parsing" | "drawing"} Step of opening a file
 * @typedef {ReturnType<typeof createWords>} Words
 */

const KILO = 2 ** 10;
const MEGA = 2 ** 20;

/** @param {Pick<import("@endue-ai/app-sdk").AppMessages, "t" | "language">} messages */
export function createWords({ t, language }) {
  const number = (
    /** @type {number} */ value,
    /** @type {Intl.NumberFormatOptions} */ options = {},
  ) => new Intl.NumberFormat(language(), options).format(value);
  const format = (/** @type {Format} */ name) => t(`format.${name}`);

  /** What Web says of a file, or what a program said. @param {Said | string} what */
  const said = (what) => {
    if (typeof what === "string") return what;
    const { id, params } = what;
    return t(
      id,
      "format" in params
        ? { ...params, format: format(/** @type {Format} */ (params.format)) }
        : params,
    );
  };

  return {
    ...{ t, format, said },

    error(/** @type {unknown} */ error) {
      if (error instanceof Problem) return said(error.said);
      return error instanceof Error ? error.message : String(error);
    },

    /** What the progress bar shows of a step. @param {Step} step @param {number | null} value @param {number} max */
    progress: (step, value, max, detail = "") => ({
      ...{ label: t(`progress.${step}`), value, max },
      detail:
        value === null ? detail : t(`done.${step}`, { done: number(value), total: number(max) }),
    }),

    /** The bar's sentences: what the page left out, and whether it shows anything without scripts. */
    left(/** @type {import("./resources.js").Left} */ { remote, missing, limit }, empty = false) {
      return [
        remote && t("bar.remote", { count: remote }),
        missing && t("bar.missing", { count: missing }),
        limit && t("bar.limit", { count: limit }),
        empty && t("bar.empty"),
      ]
        .filter(Boolean)
        .join(" ");
    },

    /** A date for people, from the ISO string the model keeps. */
    date(/** @type {string | undefined} */ iso) {
      if (!iso) return "";
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return iso;
      const options = /** @type {const} */ ({ dateStyle: "medium", timeStyle: "short" });
      return new Intl.DateTimeFormat(language(), options).format(date);
    },

    size(/** @type {number} */ count) {
      const digits = { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false };
      if (count < KILO) return t("size.bytes", { count });
      if (count < MEGA) return t("size.kilobytes", { size: number(count / KILO, digits) });
      return t("size.megabytes", { size: number(count / MEGA, digits) });
    },
  };
}
