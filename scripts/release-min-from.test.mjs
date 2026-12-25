import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { carryFromProblem, floorMinFrom } from "./release-min-from.mjs";

const CARRY = "0.5.0-pre.140";

describe("release-min-from", () => {
  it("keeps minFrom as given while the release lists no official app", () => {
    for (const minFrom of [undefined, "0.3.0", "0.6.0"])
      for (const carryFrom of [undefined, CARRY])
        assert.equal(floorMinFrom({ minFrom, carryFrom, official: false }), minFrom);
  });

  it("floors minFrom at carryFrom once the release lists an official app", () => {
    const floor = (minFrom) => floorMinFrom({ minFrom, carryFrom: CARRY, official: true });
    assert.equal(floor(undefined), CARRY, "none given");
    assert.equal(floor(""), CARRY, "an empty min-from, as a workflow passes none");
    assert.throws(
      () => floor("0.3.0"),
      (e) => e.message.includes("0.3.0") && e.message.includes(CARRY),
      "a lower one names both",
    );
    assert.equal(floor("0.6.0"), "0.6.0", "a higher one is kept");
    assert.equal(floor(CARRY), CARRY, "carryFrom itself is kept");
  });

  it("refuses a release that lists an official app without carryFrom", () => {
    for (const minFrom of [undefined, "0.6.0"])
      assert.throws(() => floorMinFrom({ minFrom, official: true }), /carryFrom/u);
    for (const carryFrom of ["v0.6.0", "next"])
      assert.throws(() => floorMinFrom({ carryFrom, official: true }), /carryFrom/u, carryFrom);
  });

  it("orders canary, candidate and final as SemVer", () => {
    const carryFrom = "0.6.0-pre.140";
    const floor = (minFrom) => floorMinFrom({ minFrom, carryFrom, official: true });
    assert.throws(() => floor("0.6.0-pre.139"), /0\.6\.0-pre\.139/u, "an earlier canary");
    assert.throws(() => floor("0.5.9"), /0\.5\.9/u, "the line before");
    assert.equal(floor("0.6.0-pre.1000"), "0.6.0-pre.1000", "numbers, not text");
    assert.equal(floor("0.6.0-rc.1"), "0.6.0-rc.1", "a candidate of the line");
    assert.equal(floor("0.6.0"), "0.6.0", "the line's final");
  });

  it("names what is wrong with a carryFrom", () => {
    assert.equal(carryFromProblem("0.6.0-pre.140"), undefined);
    assert.match(carryFromProblem("v0.6.0"), /v0\.6\.0.*without v/u);
    assert.match(carryFromProblem("next"), /next.*not a version/u);
    assert.match(carryFromProblem(6), /6.*not a version/u);
  });
});
