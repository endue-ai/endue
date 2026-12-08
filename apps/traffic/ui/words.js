// What the window says of an owner, an amount and a time, in the desk's language.

/** The owner kinds that have a name of their own, and what of the owner it is. */
const NAMED = /** @type {const} */ ({
  ...{ run: "agent", agent: "program", terminal: "title", container: "container" },
  ...{ app: "name", shell: "terminal" },
});

const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];

/** @param {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} messages */
export function createWords({ t, language }) {
  /** An amount in the largest unit it has one of. */
  function amount(/** @type {number} */ bytes, least = 0, per = "") {
    const power = Math.floor(Math.log10(Math.max(1, bytes)) / 3);
    const at = Math.max(least, Math.min(power, UNITS.length - 1));
    const value = bytes / 1000 ** at;
    return new Intl.NumberFormat(language(), {
      ...{ style: "unit", unit: UNITS[at] + per, unitDisplay: at === 0 ? "long" : "short" },
      maximumFractionDigits: value < 10 && at > 0 ? 1 : 0,
    }).format(value);
  }

  return {
    ...{ t, language },

    /** @param {import("@endue-ai/owners/types.js").Owner} owner */
    owner(owner) {
      const field = NAMED[/** @type {keyof typeof NAMED} */ (owner.kind)];
      const name = field && owner[field];
      const kind = t(`owner.${owner.kind}`);
      return name ? t("ownerNamed", { kind, name }) : kind;
    },

    /** Bytes; null is not known. */
    bytes: (/** @type {number | null} */ bytes) =>
      bytes === null ? t("bytes.unknown") : amount(bytes),

    /** Bytes a second, in kilobytes at least. */
    rate: (/** @type {number} */ bytes) => amount(bytes, 1, "-per-second"),

    when: (/** @type {number} */ at) =>
      new Intl.DateTimeFormat(language(), {
        ...{ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
      }).format(at),

    /** Names in one sentence: "a, b and c". */
    list: (/** @type {string[]} */ names) => new Intl.ListFormat(language()).format(names),
  };
}
