// What a row says, in the desk's language: the list, the radar and the detail all read it here.

const SECOND = { unit: "second", length: 1_000 };
const MINUTE = { unit: "minute", length: 60_000 };
const HOUR = { unit: "hour", length: 3_600_000 };
const DAY = { unit: "day", length: 86_400_000 };
/** The unit a time is told in, by how long it is. */
const UNITS = [
  { from: 2 * DAY.length, ...DAY },
  { from: HOUR.length, ...HOUR },
  { from: MINUTE.length, ...MINUTE },
];

/** The owner kinds that have a name of their own, and what of the owner it is. */
const NAMED = /** @type {const} */ ({
  ...{ run: "agent", agent: "program", terminal: "title", container: "container" },
  ...{ app: "name", shell: "terminal" },
});

/**
 * @param {{ t(id: string, params?: Record<string, string | number>): string, language(): string }} messages
 */
export function createWords({ t, language }) {
  /** @type {Map<string, Intl.NumberFormat>} */
  const formats = new Map();
  const number = (/** @type {number} */ value, /** @type {Intl.NumberFormatOptions} */ options) => {
    const key = language() + JSON.stringify(options);
    const format = formats.get(key) ?? new Intl.NumberFormat(language(), options);
    formats.set(key, format);
    return format.format(value);
  };

  const kind = (/** @type {string} */ name) => t(`owner.${name}`);

  /** @param {import("./model.js").Row["owner"]} owner */
  function owner(owner) {
    const field = NAMED[/** @type {keyof typeof NAMED} */ (owner.kind)];
    const name = field && owner[field];
    return name ? t("ownerNamed", { kind: kind(owner.kind), name }) : kind(owner.kind);
  }

  /** A length of time in its largest unit: "12h", or "12 hours" when `long`. */
  function time(/** @type {number} */ ms, long = false) {
    const { unit, length } = UNITS.find(({ from }) => ms >= from) ?? SECOND;
    const value = Math.floor(Math.max(0, ms) / length);
    return number(value, { style: "unit", unit, unitDisplay: long ? "long" : "narrow" });
  }

  const reach = (/** @type {"local" | "network"} */ name) => t(`reach.${name}`);

  /** @param {{ name: string, branch: string | null } | null} project */
  function project(project) {
    if (!project) return t("project.none");
    const { name, branch } = project;
    return branch ? t("project.branch", { name, branch }) : name;
  }

  const process = (/** @type {import("./model.js").Row} */ row) =>
    row.process ?? t("process.other");

  const words = {
    ...{ t, language, kind, owner, time, reach, project, process },

    age: (/** @type {import("./model.js").Row} */ { since }, /** @type {number} */ now) =>
      since === null ? "" : time(now - since),

    cpu: (/** @type {number | null} */ percent) =>
      percent === null ? "" : number(percent / 100, { style: "percent", maximumFractionDigits: 1 }),

    memory(/** @type {number | null} */ bytes) {
      if (bytes === null) return "";
      const mega = bytes / 2 ** 20;
      const [unit, value] = mega < 1000 ? ["megabyte", mega] : ["gigabyte", mega / 1024];
      const maximumFractionDigits = value < 10 ? 1 : 0;
      return number(value, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits });
    },

    /** When a process started, and how long ago. @param {import("./model.js").Row} row @param {number} now */
    started({ since }, now) {
      if (since === null) return "";
      const options = /** @type {const} */ ({ dateStyle: "medium", timeStyle: "short" });
      const at = new Intl.DateTimeFormat(language(), options).format(since);
      return t("started", { at, age: time(now - since, true) });
    },

    /** Why a row was left behind. @param {import("./model.js").Row} row */
    left({ left, project }) {
      if (!left) return "";
      return left.rule === "owner-ended" && left.was
        ? t("left.ended", { owner: owner(left.was) })
        : t("left.project", { project: project?.name ?? "" });
    },

    /** Everything a row says, in one line: what a screen reader hears. */
    row(/** @type {import("./model.js").Row} */ row, /** @type {number} */ now) {
      const { since } = row;
      return [
        ...[t("row.port", { port: row.port }), process(row), owner(row.owner)],
        ...[project(row.project), reach(row.reach)],
        ...(since === null ? [] : [t("row.age", { age: time(now - since, true) })]),
        ...(row.left ? [t("left.title")] : []),
      ].join(", ");
    },

    /** Who asked for a stop: the person, or the agent, server or app by its name. */
    asker: (/** @type {string} */ id) =>
      id === "person" ? t("asker.person") : id.replace(/^(?:agent|mcp):/, ""),

    /** Names in one sentence: "a, b and c". */
    list: (/** @type {string[]} */ names) => new Intl.ListFormat(language()).format(names),
  };
  return words;
}
