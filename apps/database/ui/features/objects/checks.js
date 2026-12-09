import { t } from "../../strings/index.js";

// What the dialogs' answers must be before a statement is written from them (PG-52): a new name
// that is there, changed and short enough for the engine, a choice of two that cannot go together.
// A refusal is an Error whose words the dialog shows in place of the script. Pure.

/** The longest name each engine keeps: PostgreSQL's 63 bytes, MySQL's 64 characters. */
const LIMITS = {
  postgresql: { max: 63, bytes: true },
  mysql: { max: 64, bytes: false },
  sqlite: { max: Number.POSITIVE_INFINITY, bytes: false },
};

/** What an operation asks for anew: what is said of none typed, and of the one it has now. */
const ASKS = {
  name: {
    empty: "features.objects.checks.typeTheNewName",
    same: "features.objects.checks.thatIsItsNameNow",
  },
  schema: {
    empty: "features.objects.checks.typeTheNewSchema",
    same: "features.objects.checks.thatIsItsSchemaNow",
  },
  database: {
    empty: "features.objects.checks.typeTheNewDatabase",
    same: "features.objects.checks.thatIsItsDatabaseNow",
  },
  owner: {
    empty: "features.objects.checks.typeTheNewOwner",
    same: "features.objects.checks.thatIsItsOwnerNow",
  },
};

/**
 * A new name as typed (never trimmed: it is written quoted, spaces and case kept), refused when
 * empty, unchanged or longer than the engine keeps.
 * @param {import("../../engines/common.js").EngineId} engine
 * @param {string | undefined} value
 * @param {string} current
 * @param {keyof typeof ASKS} [what]
 */
export function newName(engine, value, current, what = "name") {
  const name = value ?? "";
  if (name.trim() === "") throw new Error(t(ASKS[what].empty));
  if (name === current) throw new Error(t(ASKS[what].same));
  const limit = LIMITS[engine];
  const size = limit.bytes ? new TextEncoder().encode(name).length : [...name].length;
  if (size > limit.max)
    throw new Error(
      t(
        limit.bytes
          ? "features.objects.checks.keepsANameOfBytes"
          : "features.objects.checks.keepsANameOfCharacters",
        { max: String(limit.max), size: String(size) },
      ),
    );
  return name;
}

/** The answers a dialog gave: its fields' values and the choices turned on. */
export function answersOf(/** @type {unknown} */ given) {
  const answers = /** @type {{ values?: unknown, choices?: unknown }} */ (given ?? {});
  const values = /** @type {Record<string, string>} */ ({});
  if (answers.values && typeof answers.values === "object")
    for (const [key, value] of Object.entries(answers.values))
      if (typeof value === "string") values[key] = value;
  const choices = Array.isArray(answers.choices)
    ? answers.choices.filter((c) => typeof c === "string")
    : [];
  return { values, choices: /** @type {string[]} */ (choices) };
}
