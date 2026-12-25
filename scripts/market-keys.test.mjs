// The procedure around the keys that sign a signed app market (docs/security/market-signing-keys.md)
// stays true to the keys the desk ships (crates/desk-core/src/market_sign.rs): every public key there
// names its minisign key id correctly, the page's table lists each market's current and next key as
// the list does, it covers every case the procedure is for, and it holds no key material.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SOURCE = read("crates/desk-core/src/market_sign.rs");
/** The procedure, read when a test needs it. */
const page = () => read("docs/security/market-signing-keys.md");

/** A minisign public key's id, as `minisign` prints it: its 8 key-number bytes, little-endian. */
function keyId(base64) {
  const bytes = Buffer.from(base64, "base64");
  assert.equal(bytes.length, 42, `${base64} is a minisign public key`);
  assert.equal(bytes.subarray(0, 2).toString(), "Ed", `${base64} is an Ed25519 key`);
  return bytes.readBigUInt64LE(2).toString(16).toUpperCase().padStart(16, "0");
}

/** Each key constant: its name, the id its comment names, and its public key. */
function keys() {
  const found = [];
  const pattern =
    /\/\/\/[^\n]*\(minisign key id ([0-9A-F]{16})\)\.?\nconst (\w+): &str = "([^"]+)";/g;
  for (const [, named, name, key] of SOURCE.matchAll(pattern)) found.push({ named, name, key });
  return found;
}

/** The markets `shipped()` lists, each with the constants of its keys, current first. */
function shipped() {
  const body = SOURCE.split("pub(crate) fn shipped()")[1]?.split("\n}\n")[0] ?? "";
  return [...body.matchAll(/prefix: "([^"]+)"[\s\S]*?keys: vec!\[([^\]]*)\]/g)].map(
    ([, prefix, list]) => ({
      prefix,
      keys: [...list.matchAll(/(\w+)\.to_owned\(\)/g)].map((m) => m[1]),
    }),
  );
}

/** The page's key table: market, role, key id. */
function table() {
  const rows = page()
    .split("\n")
    .filter((line) => /^\| production \|/.test(line));
  return rows.map((line) => {
    const [market, role, id] = line
      .split("|")
      .slice(1, 4)
      .map((cell) => cell.trim());
    return { market, role, id };
  });
}

/** The markets a release may trust. One for development is named by the environment, never shipped. */
const MARKETS = { "https://apps.endue.ai/": "production" };

describe("market signing keys", () => {
  it("names each shipped key's minisign id correctly", () => {
    for (const { named, name, key } of keys()) assert.equal(keyId(key), named, name);
    // The id as `minisign` prints it, checked on a made-up key: number 0x0102030405060708.
    const made = Buffer.concat([Buffer.from("Ed"), Buffer.from("0807060504030201", "hex")]);
    const key = Buffer.concat([made, Buffer.alloc(32)]).toString("base64");
    assert.equal(keyId(key), "0102030405060708");
  });

  it("ships every key it names, and no key without a name in the list", () => {
    const listed = shipped().flatMap((market) => market.keys);
    assert.deepEqual(
      keys()
        .map((k) => k.name)
        .sort(),
      [...listed].sort(),
    );
    // A public key anywhere else in the source would be trusted by nobody, or by surprise.
    const inline = [...SOURCE.matchAll(/"(RW[A-Za-z0-9+/]{54})"/g)].map((m) => m[1]);
    assert.deepEqual(
      inline.sort(),
      keys()
        .map((k) => k.key)
        .sort(),
    );
  });

  it("lists in the page every shipped market's current and next key, as the desk ships them", () => {
    const byName = new Map(keys().map((k) => [k.name, k.named]));
    const rows = table();
    for (const { prefix, keys: names } of shipped()) {
      const market = MARKETS[prefix];
      assert.ok(market, `${prefix} has a name in the page`);
      const row = (role) => rows.find((r) => r.market === market && r.role === role);
      assert.equal(row("current")?.id, byName.get(names[0]), `${market} current`);
      const next = names[1] ? byName.get(names[1]) : "none yet";
      assert.equal(row("next")?.id, next, `${market} next`);
      assert.ok(names.length <= 2, `${market} ships the current key and the next one, no more`);
    }
    const listed = new Set(shipped().map((m) => MARKETS[m.prefix]));
    for (const row of rows.filter((r) => r.role === "current" || r.role === "next"))
      assert.ok(listed.has(row.market), `${row.market} is in the page but not shipped`);
    assert.equal(
      rows.some((r) => r.role === "not shipped"),
      !listed.has("production"),
    );
  });

  it("covers making, keeping, changing, leaking and losing keys, older desks and who confirms", () => {
    const PAGE = page();
    for (const heading of [
      "## What a desk holds",
      "## Who does what",
      "## Making the first two keys",
      "## Changing keys as planned",
      "## When a key leaks",
      "## When a key is lost",
      "## What older desks see",
    ])
      assert.ok(PAGE.includes(`\n${heading}\n`), heading);
    for (const role of ["Key holders", "Desk maintainer", "Market operator", "Release manager"])
      assert.ok(PAGE.includes(`**${role}**`), role);
  });

  it("holds no key material and no address", () => {
    const PAGE = page();
    // A minisign secret key, a signature, or any long base64 run (a public key belongs in the code).
    assert.doesNotMatch(PAGE, /RWRTY0Iy|untrusted comment|trusted comment:/);
    assert.doesNotMatch(PAGE, /[A-Za-z0-9+/]{40,}={0,2}/);
    assert.doesNotMatch(PAGE, /https?:\/\//);
  });
});
