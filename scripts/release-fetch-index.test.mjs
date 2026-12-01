// scripts/release-fetch-index.sh against a fake `aws` whose bucket is a folder: a signed index comes
// out as it is, one that does not verify (or has no signature) comes out as nothing and fails, and
// a channel with no index yet is no file unless --required.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./release-fetch-index.sh", import.meta.url));
const b64 = (text) => Buffer.from(text).toString("base64");

/** A key in `tauri signer`'s encoding, and a prehashed signature of bytes by it. */
function key() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  const id = randomBytes(8);
  const line = Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64");
  return {
    public: b64(`untrusted comment: minisign public key\n${line}\n`),
    sign(bytes) {
      const signature = sign(null, createHash("blake2b512").update(bytes).digest(), privateKey);
      const trusted = "timestamp:1763629920\tfile:index.json";
      const global = sign(null, Buffer.concat([signature, Buffer.from(trusted)]), privateKey);
      const sigLine = Buffer.concat([Buffer.from("ED"), id, signature]).toString("base64");
      return b64(
        `untrusted comment: signature\n${sigLine}\ntrusted comment: ${trusted}\n${global.toString("base64")}\n`,
      );
    },
  };
}

/** A bucket folder, a fake `aws s3api get-object` reading it, and a run of the script. */
function bucket() {
  const root = mkdtempSync(join(tmpdir(), "fetch-index-"));
  const store = join(root, "bucket");
  const bin = join(root, "bin");
  mkdirSync(join(store, "desk/channels/beta"), { recursive: true });
  mkdirSync(bin);
  const aws = join(bin, "aws");
  writeFileSync(
    aws,
    `#!/bin/sh\n# aws s3api get-object --bucket B --key K OUT --endpoint-url E\nkey="$6"; out="$7"\nif [ -f "${store}/$key" ]; then cp "${store}/$key" "$out"; else echo "An error occurred (NoSuchKey)" >&2; exit 254; fi\n`,
  );
  chmodSync(aws, 0o755);
  const put = (name, body) => writeFileSync(join(store, "desk/channels/beta", name), body);
  const run = (pubkey, ...args) =>
    spawnSync("bash", [SCRIPT, "beta", join(root, "beta.json"), ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        BUCKET: "b",
        ENDPOINT: "e",
        DESK_UPDATER_PUBKEY: pubkey,
      },
    });
  return { root, put, run, out: join(root, "beta.json") };
}

describe("release-fetch-index.sh", () => {
  it("passes an index the updater key signed, as it is", () => {
    const k = key();
    const b = bucket();
    const index = '{"channel":"beta","serial":3,"releases":[]}\n';
    b.put("index.json", index);
    b.put("index.json.sig", k.sign(Buffer.from(index)));
    const run = b.run(k.public);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(readFileSync(b.out, "utf8"), index);
  });

  it("refuses an index someone else wrote, or one with no signature", () => {
    const k = key();
    const other = key();
    const b = bucket();
    b.put("index.json", '{"channel":"beta","serial":9,"releases":[]}\n');
    b.put("index.json.sig", other.sign(Buffer.from("x")));
    const forged = b.run(k.public);
    assert.notEqual(forged.status, 0);
    assert.match(forged.stderr, /does not verify against the updater key/);
    assert.equal(existsSync(b.out), false);
    const bare = bucket();
    bare.put("index.json", "{}\n");
    assert.notEqual(bare.run(k.public).status, 0);
    assert.equal(existsSync(bare.out), false);
  });

  it("leaves no file for a channel with no index yet, unless one is required", () => {
    const b = bucket();
    const first = b.run(key().public);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(existsSync(b.out), false);
    assert.notEqual(b.run(key().public, "--required").status, 0);
  });
});
