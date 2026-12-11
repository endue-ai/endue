// What tokens would cost at the API's published prices, only when the person turns money on
// (endue.usage.money). Prices are decimal strings per million tokens and are added up exactly, in
// millionths of a millionth of the currency (as ADR 0336 does with sums). The person's own table
// (endue.usage.prices) wins over the one Usage ships; a model the table lacks has no price.

/** @typedef {{ input: string, output: string, cacheRead: string, cacheWrite: string }} Prices */
/** @typedef {{ date: string, currency: string, models: Record<string, Prices> }} Table */

const KINDS = /** @type {const} */ (["input", "output", "cacheRead", "cacheWrite"]);
const DECIMAL = /^(\d{1,9})(?:\.(\d{1,6}))?$/;
const MILLION = 1_000_000n;

/** A decimal string as millionths, or undefined when it is not one. @param {unknown} text */
export function micro(text) {
  const match = typeof text === "string" ? DECIMAL.exec(text) : null;
  if (!match) return undefined;
  return BigInt(match[1] ?? "0") * MILLION + BigInt((match[2] ?? "").padEnd(6, "0"));
}

/** Whether `value` is a usable table. @param {unknown} value @returns {value is Table} */
function isTable(value) {
  const table = /** @type {Partial<Table> | null} */ (value);
  return (
    typeof table === "object" &&
    table !== null &&
    typeof table.date === "string" &&
    typeof table.currency === "string" &&
    typeof table.models === "object" &&
    table.models !== null &&
    Object.keys(table.models).length > 0
  );
}

/**
 * The table in force: the person's when it holds a model, else the shipped one.
 * @param {unknown} shipped
 * @param {unknown} person
 * @returns {Table | undefined}
 */
export function tableOf(shipped, person) {
  if (isTable(person)) return person;
  return isTable(shipped) ? shipped : undefined;
}

/**
 * The cost of `rows` in 10⁻¹² of the currency, or undefined when one row's model has no price.
 * @param {Array<{ model?: string } & Record<typeof KINDS[number], number>>} rows
 * @param {Table} table
 */
export function costOf(rows, table) {
  let sum = 0n;
  for (const row of rows) {
    if (row.input + row.output + row.cacheRead + row.cacheWrite === 0) continue;
    const prices = row.model ? table.models[row.model] : undefined;
    if (!prices) return undefined;
    for (const kind of KINDS) {
      const price = micro(prices[kind]);
      if (price === undefined) return undefined;
      sum += BigInt(row[kind]) * price;
    }
  }
  return sum;
}

/**
 * The cost as the person reads it: cents, or more digits when it is under one.
 * @param {bigint} cost
 * @param {string} currency
 * @param {string} language
 */
export function priceText(cost, currency, language) {
  const whole = cost / 10n ** 12n;
  const value = Number(whole) + Number(cost - whole * 10n ** 12n) / 1e12;
  const small = value > 0 && value < 0.01;
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency,
    minimumFractionDigits: small ? 4 : 2,
    maximumFractionDigits: small ? 4 : 2,
  }).format(value);
}
