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

  /** A country's name, from its code. */
  function country(/** @type {string} */ code) {
    try {
      return new Intl.DisplayNames(language(), { type: "region" }).of(code) ?? code;
    } catch {
      return code;
    }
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

    /** A day, without its time. */
    day: (/** @type {number} */ at) =>
      new Intl.DateTimeFormat(language(), { dateStyle: "medium", timeZone: "UTC" }).format(at),

    country,

    /**
     * Where an address is, as approximate as the database: Unplaced when it says nothing of a place.
     * @param {import("./places.js").Answer | undefined} answer
     */
    place(answer) {
      if (!answer || typeof answer !== "object" || !answer.country) return t("unplaced");
      const where = country(answer.country);
      if (answer.city) return t("place.city", { city: answer.city, country: where });
      if (answer.region) return t("place.region", { region: answer.region, country: where });
      return t("place.country", { country: where });
    },

    /** The network an address belongs to, or undefined. @param {import("./places.js").Answer | undefined} answer */
    network(answer) {
      const network = answer && typeof answer === "object" ? answer.network : undefined;
      if (!network) return undefined;
      const { number, organisation } = network;
      return organisation
        ? t("network", { organisation, number })
        : t("network.number", { number });
    },

    /** Two letters from an owner's name, or from its kind's, that tell it apart beside its colour. */
    letters(/** @type {import("@endue-ai/owners/types.js").Owner} */ owner) {
      const field = NAMED[/** @type {keyof typeof NAMED} */ (owner.kind)];
      const name = (field && owner[field]) || t(`owner.${owner.kind}`);
      const [a = "?", b = ""] = Array.from(String(name).replace(/[^\p{L}\p{N}]/gu, ""));
      return a.toLocaleUpperCase(language()) + b.toLocaleLowerCase(language());
    },

    /** Names in one sentence: "a, b and c". */
    list: (/** @type {string[]} */ names) => new Intl.ListFormat(language()).format(names),
  };
}
