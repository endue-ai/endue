// The carry floor (ADR 0860): a release that lists official apps leaves them out of its packages, so
// a desk that takes it must carry its official apps over the update. `carryFrom` is the lowest
// version that does (scripts/release-apps.json, written by the bake into official-apps.json). Such a
// release's minFrom is at least carryFrom: an older desk first updates to a build at or above it.
// Versions order as SemVer, as the updater orders them (crates/desk-update policy): a canary
// X.Y.Z-pre.N is below X.Y.Z-rc.N and X.Y.Z, so one carryFrom serves every channel.
import { compare, parse } from "./release-version.mjs";

/** Why `carryFrom` is not a version a list may name, or undefined when it is one. */
export function carryFromProblem(carryFrom) {
  if (typeof carryFrom !== "string" || !parse(carryFrom))
    return `carryFrom ${carryFrom} is not a version`;
  if (carryFrom.startsWith("v")) return `carryFrom ${carryFrom} must be written without v`;
  return undefined;
}

/**
 * The minFrom a release writes: `minFrom` as given while it lists no official app (`official`);
 * otherwise at least `carryFrom`, which must be there. A lower minFrom is refused.
 */
export function floorMinFrom({ minFrom, carryFrom, official }) {
  const given = minFrom || undefined;
  if (!official) return given;
  if (carryFrom === undefined)
    throw new Error("the release lists official apps but its bake's list names no carryFrom");
  const problem = carryFromProblem(carryFrom);
  if (problem) throw new Error(problem);
  if (given === undefined) return carryFrom;
  if (parse(given) && compare(given, carryFrom) < 0)
    throw new Error(
      `minFrom ${given} is below carryFrom ${carryFrom}: a desk before ${carryFrom} would lose its official apps`,
    );
  return given;
}
