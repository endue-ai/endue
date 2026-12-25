// What the oldest desk that takes a release listing official apps reads of it (#1979, ADR 0939):
// carryFrom names that desk, so it is the one to stay readable for. Its rules are frozen here: the
// schemas of its tag under frozen-specs/desk-<carryFrom> (#2000), and the checks its code adds
// (desk-core core_official.rs check_manifest, core_official_entry.rs entries, core_official_start.rs
// served_kind at v0.8.1). A release that desk cannot read fails its update check, or loses the
// official apps it carries over the update: one unreadable bundle loses that app, one unreadable
// listing or permission loses them all. And the desk the release brings carries an app over only
// while the list asks nothing for it that the app held on the desk it updates from (desk-core
// core_carry.rs): each app's permissions at that tag are frozen under
// release-apps-compat/desk-<carryFrom>, and an app that asks for more stays in the installer. When
// carryFrom moves, freeze the new tag's schemas and permissions.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { ROOT } from "./codegen/load.mjs";
import { frozenRules } from "./frozen-specs.mjs";
import { bakeRelease, readCarryFrom, readList } from "./release-apps.mjs";
import { releaseFromDist } from "./release-manifest.mjs";

const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** What each official app held at a tag: release-apps-compat/desk-<version>/permissions.json. */
const HELD = join(import.meta.dirname, "release-apps-compat");

/** The frozen schemas of desk `version`, one validator per definition the desk reads. */
function rulesOf(version) {
  const { def, read } = frozenRules(version);
  return {
    bundle: def("market/v0/market", "OfficialBundle"),
    release: def("update/v0/release", "ReleaseManifest"),
    permission: def("app/v0/permission", "Permission"),
    kinds: read("update/v0/release").$defs.ReleaseAppKind.enum,
  };
}

const said = (validate) => JSON.stringify(validate.errors?.slice(0, 3));

/** The bundles and release.json a release cut from this checkout lists. */
function thisRelease() {
  const dist = mkdtempSync(join(tmpdir(), "release-apps-compat-"));
  made.push(dist);
  bakeRelease({ out: dist });
  const version = "0.9.0-pre.1";
  const artifact = `endue_${version}_darwin-aarch64.app.tar.gz`;
  writeFileSync(join(dist, artifact), "bytes");
  const signature = Buffer.from("untrusted comment: a signature\n").toString("base64");
  writeFileSync(join(dist, `${artifact}.sig`), `${signature}\n`);
  const release = releaseFromDist(dist, {
    version,
    base: "https://releases.example.test/desk",
    notes: "n",
    commit: "c46d12b",
    date: "2026-12-24T00:00:00Z",
  });
  const bundles = readdirSync(dist)
    .filter((name) => name.endsWith(".desk-app"))
    .map((name) => JSON.parse(readFileSync(join(dist, name), "utf8")));
  return { release, bundles };
}

describe("release-apps: what the stepping stone's desk reads", () => {
  const carryFrom = readCarryFrom();
  const rules = rulesOf(carryFrom);
  const { release, bundles } = thisRelease();
  const listed = release.desk.apps ?? {};

  it("the rules frozen are those of carryFrom's tag", () => {
    assert.equal(carryFrom, "0.8.1");
    assert.deepEqual(rules.kinds, ["app", "view", "pack"]);
  });

  it("release.json passes its ReleaseManifest, with kinds and permissions it reads", () => {
    assert.ok(Object.keys(listed).length > 0, "this checkout's release lists official apps");
    assert.ok(rules.release(release), said(rules.release));
    for (const [id, app] of Object.entries(listed)) {
      assert.ok(rules.kinds.includes(app.kind), `${id}: kind ${app.kind}`);
      for (const asked of app.permissions)
        assert.ok(
          rules.permission(asked),
          `${id}: ${JSON.stringify(asked)} ${said(rules.permission)}`,
        );
    }
  });

  it("every bundle passes its OfficialBundle and is an app it loads as official", () => {
    assert.equal(bundles.length, Object.keys(listed).length);
    for (const bundle of bundles) {
      const { manifest } = bundle;
      assert.ok(rules.bundle(bundle), `${manifest.id}: ${said(rules.bundle)}`);
      const app = listed[manifest.id];
      assert.ok(app, `${manifest.id} is listed`);
      assert.equal(manifest.version, app.version, manifest.id);
      assert.ok(["ui", "view"].includes(manifest.kind), `${manifest.id}: kind ${manifest.kind}`);
      assert.equal(manifest.native, undefined, `${manifest.id} has a native block`);
      assert.equal(app.kind, manifest.kind === "view" ? "view" : "app", manifest.id);
    }
  });

  it("refuses what that desk could not read", () => {
    const [bundle] = bundles;
    const later = { ...bundle, manifest: { ...bundle.manifest, notes: "a field it never knew" } };
    assert.equal(rules.bundle(later), false, "a manifest field newer than the desk");
    const [id, app] = Object.entries(listed)[0];
    const theme = {
      ...release,
      desk: { ...release.desk, apps: { [id]: { ...app, kind: "theme" } } },
    };
    assert.equal(rules.release(theme), false, "a kind it has no name for");
    assert.ok(rules.permission({ permission: "ui:notify" }), "one it reads");
    assert.equal(rules.permission({ permission: "notes:read" }), false, "one it cannot read");
  });

  /** What `id` asks now that it did not hold at carryFrom, compared as the core does: whole. */
  const held = JSON.parse(
    readFileSync(join(HELD, `desk-${carryFrom}`, "permissions.json"), "utf8"),
  ).permissions;
  const canonical = (value) =>
    JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    );
  const more = ({ id, folder }) => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "apps", folder, "app.json"), "utf8"));
    const before = (held[id] ?? []).map(canonical);
    return (manifest.permissions ?? []).filter((p) => !before.includes(canonical(p)));
  };

  it("carries every app that leaves the installer: none asks for more than it held then", () => {
    const leaving = readList().filter((app) => app.installer === false);
    assert.ok(leaving.length > 0);
    for (const app of leaving) {
      assert.ok(held[app.id], `${app.id} was on a desk of ${carryFrom}`);
      assert.deepEqual(more(app), [], `${app.id} asks for more than it held at ${carryFrom}`);
    }
  });

  it("names why endue.ports, endue.traffic and endue.chat-digest stay in the installer", () => {
    const list = readList();
    const asks = {
      "endue.ports": [
        { permission: "cmd:invoke", ids: ["desk.apps.need", "desk.apps.install-official"] },
      ],
      "endue.traffic": [
        { permission: "cmd:invoke", ids: ["desk.apps.need", "desk.apps.install-official"] },
      ],
      // Its views read and run with its own grants since ADR 0948.
      "endue.chat-digest": [
        { permission: "data:read", kinds: ["message"] },
        { permission: "cmd:invoke", ids: ["endue.chat.reply", "endue.chat.show"] },
      ],
    };
    for (const [id, asked] of Object.entries(asks)) {
      const app = list.find((a) => a.id === id);
      assert.equal(app?.installer, true, id);
      assert.deepEqual(more(app), asked, id);
    }
  });
});
