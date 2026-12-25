import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { writeBundle, writeList } from "./release-apps.mjs";
import {
  appKind,
  checkNames,
  entryFor,
  listed,
  promotable,
  pruned,
  readDist,
  releaseFromDist,
  releaseManifest,
  rolledOut,
  soakedCandidate,
  targetsOf,
  unlisted,
  withRollout,
} from "./release-manifest.mjs";

const BASE = "https://releases.example.test/desk";

/** A release folder for 0.2.0 as the build jobs leave it. */
function dist() {
  const root = mkdtempSync(join(tmpdir(), "release-manifest-"));
  const files = {
    "endue-desk_0.2.0_darwin-aarch64.app.tar.gz": "mac arm",
    "endue-desk_0.2.0_darwin-aarch64.dmg": "mac arm image",
    "endue-desk_0.2.0_windows-x86_64-setup.exe": "windows",
    "endue-desk_0.2.0_linux-x86_64.AppImage": "linux appimage",
    "endue-desk_0.2.0_linux-x86_64.deb": "linux deb",
    SHA256SUMS: "sums",
  };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, name), text);
    if (!name.endsWith(".dmg") && name !== "SHA256SUMS")
      writeFileSync(join(root, `${name}.sig`), `sig of ${name}\n`);
  }
  return root;
}

const MANIFEST = { name: "App", version: "1.2.0", kind: "ui", permissions: [{ permission: "x" }] };
/** The stepping stone the bake's list names: a canary of the line, below 0.2.0. */
const CARRY = "0.2.0-pre.140";
/** A release folder with official bundles for `ids` and the bake's list: it and their names. */
function appsDist(ids, carryFrom = CARRY) {
  const root = dist();
  for (const sig of readdirSync(root))
    if (sig.endsWith(".sig")) writeFileSync(join(root, sig), "c2lnbmF0dXJlIG9mIHRoaXM=\n");
  const add = (id) => writeBundle(root, { manifest: { id, ...MANIFEST }, files: {} });
  return [root, writeList(root, ids.map(add), carryFrom).map((b) => b.name)];
}
const entry = (version, date) => ({
  version,
  date,
  rollout: 100,
  targets: ["linux-x86_64"],
  release: `releases/${version}/release.json`,
});
const NOW = "2026-11-20T09:00:00Z";
const ARGS = { version: "0.2.0", base: BASE, notes: "n", commit: "c46d12b", date: NOW };

describe("release-manifest", () => {
  it("identifies the formal 0.4.0 installers independently from the server CLI", () => {
    const version = "0.4.0";
    for (const [suffix, targets] of [
      ["darwin-aarch64.app.tar.gz", ["darwin-aarch64", "darwin-aarch64-app"]],
      ["windows-x86_64-setup.exe", ["windows-x86_64-nsis", "windows-x86_64"]],
      ["windows-x86_64.msi", ["windows-x86_64-msi"]],
      ["linux-x86_64.deb", ["linux-x86_64-deb"]],
      ["linux-x86_64.AppImage", ["linux-x86_64-appimage", "linux-x86_64"]],
    ]) {
      assert.deepEqual(targetsOf(`endue_${version}_${suffix}`, version), targets);
    }
    assert.deepEqual(targetsOf("endue-cli_0.4.0_linux-x86_64.tar.gz", version), []);
    assert.deepEqual(targetsOf("endue_0.4.0_linux-x86_64.deb.sig", version), []);
  });

  it("release.json lists every updater artifact under each target name the updater looks up", () => {
    const files = readDist(dist(), "0.2.0");
    assert.deepEqual(files.map((f) => f.name).sort(), [
      "endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
      "endue-desk_0.2.0_linux-x86_64.AppImage",
      "endue-desk_0.2.0_linux-x86_64.deb",
      "endue-desk_0.2.0_windows-x86_64-setup.exe",
    ]);
    const release = releaseManifest({
      version: "0.2.0",
      base: `${BASE}/`,
      notes: "https://github.com/endue-ai/Desk/releases/tag/v0.2.0",
      commit: "c46d12b",
      date: NOW,
      files,
    });
    assert.deepEqual(Object.keys(release.platforms).sort(), [
      "darwin-aarch64",
      "darwin-aarch64-app",
      "linux-x86_64",
      "linux-x86_64-appimage",
      "linux-x86_64-deb",
      "windows-x86_64",
      "windows-x86_64-nsis",
    ]);
    assert.deepEqual(release.platforms["windows-x86_64-nsis"], {
      url: `${BASE}/releases/0.2.0/endue-desk_0.2.0_windows-x86_64-setup.exe`,
      signature: "sig of endue-desk_0.2.0_windows-x86_64-setup.exe",
    });
    assert.equal(
      release.platforms["linux-x86_64"].url,
      release.platforms["linux-x86_64-appimage"].url,
    );
    // sha256 of the 9 bytes "linux deb".
    assert.deepEqual(release.desk.artifacts["linux-x86_64-deb"], {
      sha256: createHash("sha256").update("linux deb").digest("hex"),
      size: 9,
    });
    assert.equal(release.desk.minFrom, undefined);
    assert.equal(releaseManifest({ ...ARGS, minFrom: "0.1.0", files }).desk.minFrom, "0.1.0");
    assert.equal(
      targetsOf("endue-desk_0.2.0_darwin-aarch64.dmg", "0.2.0").length,
      0,
      "a disk image is for people",
    );
    assert.deepEqual(
      targetsOf("endue-desk_0.2.0_windows-x86_64.msi", "0.2.0"),
      ["windows-x86_64-msi"],
      "the CEF desk's MSI updates the desks installed from it, never an NSIS one (#47)",
    );
    assert.throws(
      () => releaseManifest({ version: "0.2.0", base: BASE, files: [] }),
      /no updater artifacts/u,
    );
  });

  it("list puts a build in version order, replaces its own version and raises the serial", () => {
    const first = listed(undefined, entry("0.2.1-pre.4", NOW), { channel: "canary", now: NOW });
    assert.equal(first.serial, 1);
    const second = listed(first, entry("0.2.1-pre.10", NOW), { channel: "canary", now: NOW });
    const third = listed(second, entry("0.2.1-pre.4", "2026-11-21T00:00:00Z"), {
      channel: "canary",
      now: NOW,
    });
    assert.deepEqual(
      third.releases.map((r) => r.version),
      ["0.2.1-pre.10", "0.2.1-pre.4"],
    );
    assert.equal(third.releases[1].date, "2026-11-21T00:00:00Z");
    assert.equal(third.serial, 3);
    assert.equal(third.channel, "canary");
    const release = releaseManifest({ ...ARGS, files: readDist(dist(), "0.2.0") });
    assert.deepEqual(entryFor(release), {
      version: "0.2.0",
      commit: "c46d12b",
      date: NOW,
      rollout: 100,
      targets: [
        "darwin-aarch64",
        "darwin-aarch64-app",
        "linux-x86_64",
        "linux-x86_64-appimage",
        "linux-x86_64-deb",
        "windows-x86_64",
        "windows-x86_64-nsis",
      ],
      release: "releases/0.2.0/release.json",
    });
  });

  it("unlist removes only the named build", () => {
    const index = listed(
      listed(undefined, entry("0.1.0", NOW), { channel: "stable", now: NOW }),
      entry("0.2.0", NOW),
      { channel: "stable", now: NOW },
    );
    const after = unlisted(index, "0.2.0", { now: NOW });
    assert.deepEqual(
      after.releases.map((r) => r.version),
      ["0.1.0"],
    );
    assert.equal(after.serial, index.serial + 1);
    assert.throws(() => unlisted(after, "0.3.0", { now: NOW }), /not on the stable index/u);
  });

  it("prune drops canary builds older than two weeks but the newest, deleting only unlisted files", () => {
    const old = "2026-11-01T00:00:00Z";
    let index;
    for (const [version, date] of [
      ["0.2.1-pre.1", old],
      ["0.2.1-pre.2", old],
      ["0.2.1-pre.3", "2026-11-10T00:00:00Z"],
    ]) {
      index = listed(index, entry(version, date), { channel: "canary", now: NOW });
    }
    const beta = { channel: "beta", serial: 1, releases: [entry("0.2.1-pre.2", old)] };
    const { index: kept, remove } = pruned(index, { now: NOW, days: 14, keep: [beta] });
    assert.deepEqual(
      kept.releases.map((r) => r.version),
      ["0.2.1-pre.3"],
    );
    assert.deepEqual(remove, ["0.2.1-pre.1"], "beta still lists pre.2");
    assert.equal(kept.serial, index.serial + 1);
    const lone = listed(undefined, entry("0.2.1-pre.1", old), { channel: "canary", now: NOW });
    assert.deepEqual(pruned(lone, { now: NOW }), { index: lone, remove: [] }, "the newest stays");
  });

  it("pick chooses the newest build that has been on canary three days", () => {
    let index;
    for (const [version, date] of [
      ["0.2.1-pre.5", "2026-11-15T00:00:00Z"],
      ["0.2.1-pre.6", "2026-11-17T08:00:00Z"],
      ["0.2.1-pre.7", "2026-11-19T00:00:00Z"],
    ]) {
      index = listed(index, entry(version, date), { channel: "canary", now: NOW });
    }
    assert.equal(promotable(index, { now: NOW, days: 3 }), "0.2.1-pre.6");
    assert.equal(promotable(index, { now: "2026-11-16T00:00:00Z", days: 3 }), undefined);
  });

  it("rollout sets a listed build's share and raises the serial; nothing else moves", () => {
    const index = listed(
      listed(undefined, entry("0.4.0", NOW), { channel: "stable", now: NOW }),
      withRollout(entry("0.4.1", NOW), 10),
      { channel: "stable", now: NOW },
    );
    assert.deepEqual(
      index.releases.map((r) => [r.version, r.rollout]),
      [
        ["0.4.1", 10],
        ["0.4.0", 100],
      ],
    );
    const wider = rolledOut(index, "0.4.1", 50, { now: NOW });
    assert.equal(wider.serial, index.serial + 1);
    assert.deepEqual(
      wider.releases.map((r) => [r.version, r.rollout]),
      [
        ["0.4.1", 50],
        ["0.4.0", 100],
      ],
    );
    assert.equal(
      rolledOut(wider, "0.4.1", 0, { now: NOW }).releases[0].rollout,
      0,
      "0 stops new desks",
    );
    assert.throws(() => rolledOut(index, "0.3.0", 50, { now: NOW }), /not on the stable index/u);
    for (const bad of [101, -1, 12.5, "half"]) {
      assert.throws(
        () => withRollout(entry("0.4.1", NOW), bad),
        /not a rollout share/u,
        String(bad),
      );
    }
  });

  it("a line's final waits for its newest candidate to have been on beta three days", () => {
    const at = (version, date, commit) => ({ ...entry(version, date), commit });
    let beta;
    for (const build of [
      at("0.4.0-rc.30", "2026-11-10T00:00:00Z", "aaa"),
      at("0.4.0", "2026-11-14T00:00:00Z", "aaa"),
      at("0.4.1-rc.41", "2026-11-16T00:00:00Z", "bbb"),
      at("0.3.4-rc.42", "2026-11-12T00:00:00Z", "ccc"),
    ]) {
      beta = listed(beta, build, { channel: "beta", now: NOW });
    }
    const line = "release/v0.4";
    assert.deepEqual(
      [soakedCandidate(beta, { line, now: NOW, days: 3 })].map((r) => [r.version, r.commit]),
      [["0.4.1-rc.41", "bbb"]],
      "the final 0.4.0 is not a candidate; 0.3's candidate is not 0.4's",
    );
    assert.equal(
      soakedCandidate(beta, { line, now: "2026-11-18T00:00:00Z" }),
      undefined,
      "too young",
    );
    const newer = listed(beta, at("0.4.1-rc.50", "2026-11-19T00:00:00Z", "ddd"), {
      channel: "beta",
      now: NOW,
    });
    assert.equal(
      soakedCandidate(newer, { line, now: NOW }),
      undefined,
      "a newer candidate restarts the wait",
    );
    assert.equal(soakedCandidate(undefined, { line, now: NOW }), undefined, "no beta index yet");
    assert.equal(soakedCandidate(beta, { line: "release/v0.3", now: NOW }).version, "0.3.4-rc.42");
    assert.throws(() => soakedCandidate(beta, { line: "v0.4.0", now: NOW }), /not a release line/u);
  });

  it("names a bundle's kind as the market does: a look, a view and a pack as they are, any other app as app", () => {
    for (const kind of ["theme", "design-system", "view", "pack"])
      assert.equal(appKind(kind), kind);
    for (const kind of ["ui", "connector", "library", "logic", "tool", "policy", undefined])
      assert.equal(appKind(kind), "app", String(kind));
  });

  it("check-files accepts official bundles and refuses two bundles for one id", () => {
    const [root] = appsDist(["endue.one", "desk.two"]);
    const names = readdirSync(root);
    checkNames(names, "0.2.0");
    const twice = `endue.one-${"0".repeat(64)}.desk-app`;
    assert.throws(() => checkNames([...names, twice], "0.2.0"), /two bundles for endue\.one/u);
    for (const extra of [`acme.x-${"1".repeat(64)}.desk-app`, "endue.x.desk-app", "apps.json"])
      assert.throws(() => checkNames([...names, extra], "0.2.0"), /Unexpected or unpaired/u);
  });

  it("a bundle renamed to another digest is refused", () => {
    const [root, [one]] = appsDist(["endue.one"]);
    renameSync(join(root, one), join(root, `endue.one-${"0".repeat(64)}.desk-app`));
    assert.throws(() => releaseFromDist(root, ARGS), /endue\.one-0{64}\.desk-app does not match/u);
  });

  it("a release folder without bundles keeps minFrom as given", () => {
    const written = releaseFromDist(dist(), ARGS);
    assert.ok(!("apps" in written.desk));
    assert.ok(!("minFrom" in written.desk), "no floor without an official app");
    assert.deepEqual(written, releaseManifest({ ...ARGS, files: readDist(dist(), "0.2.0") }));
    const floored = releaseFromDist(dist(), { ...ARGS, minFrom: "0.1.0" });
    assert.equal(floored.desk.minFrom, "0.1.0");
  });
});

/** specs/update/v0, the formats a desk reads (#319): one validator per document. */
function updateSpec() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const name of ["index", "release"]) {
    const url = new URL(`../specs/update/v0/${name}.schema.json`, import.meta.url);
    ajv.addSchema(JSON.parse(readFileSync(url, "utf8")));
  }
  const id = (doc, def) => `https://endue.ai/specs/update/v0/${doc}.schema.json#/$defs/${def}`;
  const check = (validate, value, what) =>
    assert.ok(validate(value), `${what}: ${JSON.stringify(validate.errors, null, 2)}`);
  const index = ajv.getSchema(id("index", "ReleaseIndex"));
  const release = ajv.getSchema(id("release", "ReleaseManifest"));
  return {
    index: (value, what) => check(index, value, what),
    release: (value, what) => check(release, value, what),
  };
}

describe("release-manifest and specs/update/v0", () => {
  it("release.json and index.json written by the scripts pass specs/update/v0", () => {
    const spec = updateSpec();
    const root = mkdtempSync(join(tmpdir(), "release-spec-"));
    for (const name of [
      "endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
      "endue-desk_0.2.0_windows-x86_64-setup.exe",
      "endue-desk_0.2.0_linux-x86_64.deb",
    ]) {
      writeFileSync(join(root, name), `bytes of ${name}`);
      const signature = Buffer.from(`untrusted comment: signature of ${name}\n`).toString("base64");
      writeFileSync(join(root, `${name}.sig`), `${signature}\n`);
    }
    const commit = "c46d12b7e1a0c46d12b7e1a0c46d12b7e1a0c46d";
    const files = readDist(root, "0.2.0");
    const release = releaseManifest({ ...ARGS, commit, minFrom: "0.1.0", files });
    spec.release(release, "release.json");
    const first = listed(undefined, entryFor(release), { channel: "canary", now: NOW });
    spec.index(first, "the first canary index");
    const older = { ...entryFor(release), version: "0.1.9", date: "2026-10-01T09:00:00Z" };
    const two = listed(first, older, { channel: "canary", now: NOW });
    spec.index(two, "an index of two");
    spec.index(unlisted(two, "0.1.9", { now: NOW }), "an index after a rollback");
    spec.index(pruned(two, { now: NOW, days: 14 }).index, "a pruned index");
    spec.index(rolledOut(two, "0.2.0", 10, { now: NOW }), "an index rolling out to a tenth");
    spec.index(rolledOut(two, "0.2.0", 0, { now: NOW }), "an index with a stopped rollout");
    assert.equal(two.serial, 2);
  });

  it("release.json lists the bundles in dist with their digest, size and permissions", () => {
    const [root, names] = appsDist(["endue.one", "desk.two"]);
    const written = releaseFromDist(root, ARGS);
    updateSpec().release(written, "release.json with apps");
    const expected = names.map((name) => {
      const bytes = readFileSync(join(root, name));
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const measured = { url: `${BASE}/apps/${name}`, sha256, size: bytes.length, groups: [] };
      return [name.slice(0, -74), { ...MANIFEST, kind: "app", ...measured }];
    });
    assert.deepEqual(written.desk.apps, Object.fromEntries(expected));
  });

  it("release.json and its listing carry the carry floor", () => {
    const spec = updateSpec();
    const [root] = appsDist(["endue.one"]);
    const written = releaseFromDist(root, ARGS);
    assert.equal(written.desk.minFrom, CARRY, "no min-from given");
    assert.equal(entryFor(written).minFrom, CARRY);
    spec.release(written, "release.json with the carry floor");
    spec.index(listed(undefined, entryFor(written), { channel: "canary", now: NOW }), "its index");
    const below = { ...ARGS, minFrom: "0.1.0" };
    assert.throws(() => releaseFromDist(root, below), /0\.1\.0.*0\.2\.0-pre\.140/u);
    assert.equal(
      releaseFromDist(root, { ...ARGS, minFrom: "0.2.0-rc.1" }).desk.minFrom,
      "0.2.0-rc.1",
    );
    const [bare] = appsDist(["endue.one"], "");
    assert.throws(() => releaseFromDist(bare, ARGS), /carryFrom/u, "a bake's list without it");
  });
});
