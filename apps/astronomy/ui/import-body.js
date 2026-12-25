import { worded } from "@endue-ai/ui";

/** The most a file of one object may hold, in bytes. */
export const MOST = 1_000_000;
/** Why a file is not one the window draws, as a message id, by the error it failed with. */
const REASONS = { size: "importTooLarge", SBDB: "importNotSbdb", elements: "importNoEllipse" };

/** What is wrong with the file the person chose, in the desk's language. */
export function importProblem(error, t) {
  const id = error instanceof SyntaxError ? REASONS.SBDB : REASONS[error.message];
  return id ? t(id) : worded(t("importNotRead"), error).message;
}

// Parse a single-object JPL SBDB result from a user-selected file. The simulator uses
// bound two-body elements, referred to the heliocentric J2000 ecliptic.
export function readSmallBody(record) {
  const obj = record?.object,
    orbit = record?.orbit;
  if (
    !obj?.des ||
    typeof obj.des !== "string" ||
    obj.des.length > 100 ||
    !Array.isArray(orbit?.elements) ||
    orbit.equinox !== "J2000"
  )
    throw Error("SBDB");
  const fields = new Map(orbit.elements.map((item) => [item?.name, item?.value]));
  const numbers = [
    orbit.epoch,
    ...["a", "e", "i", "om", "w", "ma", "per"].map((key) => fields.get(key)),
  ].map((v) =>
    typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : Number.NaN,
  );
  const [epoch, a, e, i, , , , period] = numbers;
  if (
    !numbers.every(Number.isFinite) ||
    epoch < 1 ||
    epoch > 1e7 ||
    a <= 0 ||
    a > 1e6 ||
    e < 0 ||
    e >= 1 ||
    i < 0 ||
    i > 180 ||
    period < 0.000001 ||
    period > 1e12
  )
    throw Error("elements");
  const group = obj.orbit_class?.code;
  const kind = obj.kind?.startsWith("c") ? "comet" : group === "TNO" ? "tno" : "asteroid";
  return {
    id: `sb-${obj.des}`,
    name: String(obj.fullname ?? obj.des)
      .trim()
      .slice(0, 180),
    kind,
    parent: "sun",
    alias: obj.des,
    elements: numbers,
  };
}
