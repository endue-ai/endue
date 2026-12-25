import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { BUNDLE_MAX, bake, bakeRelease, readCarryFrom, readList, verify } from "./release-apps.mjs";

const ROOT = join(import.meta.dirname, "..");
const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const temp = (name) => {
  const dir = mkdtempSync(join(tmpdir(), `release-apps-${name}-`));
  dirs.push(dir);
  return dir;
};

// Git kept off the user's and the system's config, writing only the team's identity.
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const IDENTITY = ["-c", "user.name=endue-team", "-c", "user.email=team@endue.ai"];
const git = (cwd, ...args) =>
  execFileSync("git", [...IDENTITY, ...args], { cwd, env: ENV, encoding: "utf8" });

/** `files` (path → text or Buffer) written under `root`. */
function write(root, files) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data);
  }
}

/** A git repository holding `files`, committed. */
function repo(files) {
  const root = temp("repo");
  git(root, "init", "-q", "-b", "main");
  write(root, files);
  commit(root);
  return root;
}

function commit(root, message = "fixture") {
  git(root, "add", "-A");
  git(root, "commit", "-q", "--no-gpg-sign", "-m", message);
}

const manifest = (id, extra = {}) => {
  const app = { id, name: `App ${id}`, version: "0.1.0", kind: "ui", entry: "ui/index.html" };
  const permissions = [{ permission: "net:connect", hosts: ["example.test"] }];
  return `${JSON.stringify({ ...app, permissions, ...extra }, null, 2)}\n`;
};

/** Two apps, the second in the dev-tools group. */
const TWO = [
  { id: "endue.one", folder: "one", groups: [] },
  { id: "endue.two", folder: "two", groups: ["dev-tools"] },
];
const twoApps = () =>
  repo({
    "apps/one/app.json": manifest("endue.one"),
    "apps/one/ui/index.html": "<!doctype html>\n<p>one</p>\n",
    "apps/one/ui/main.js": "export const one = 1;\nexport const more = 2;\n",
    "apps/two/app.json": manifest("endue.two"),
    "apps/two/ui/index.html": "<!doctype html>\n<p>two</p>\n",
  });

/** The bundle files in `dir`, by name, with their bytes. */
const bundles = (dir) => {
  const names = readdirSync(dir).sort();
  return Object.fromEntries(names.map((name) => [name, readFileSync(join(dir, name))]));
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** specs/update/v0 ReleaseApp, loaded as release-manifest.test.mjs loads the update spec. */
function releaseApp() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const name of ["index", "release"]) {
    const url = new URL(`../specs/update/v0/${name}.schema.json`, import.meta.url);
    ajv.addSchema(JSON.parse(readFileSync(url, "utf8")));
  }
  return ajv.getSchema("https://endue.ai/specs/update/v0/release.schema.json#/$defs/ReleaseApp");
}

describe("release-apps: the official list", () => {
  it("names each official app once, under the desk's own names, with a folder that holds it", () => {
    const list = readList();
    assert.equal(list.length, 29);
    const ids = list.map((app) => app.id);
    assert.equal(new Set(ids).size, ids.length, "an id listed twice");
    assert.equal(new Set(list.map((app) => app.folder)).size, ids.length, "a folder listed twice");
    for (const app of list) {
      assert.match(app.id, /^(endue|desk)\.[a-z0-9][a-z0-9.-]*$/u);
      const file = join(ROOT, "apps", app.folder, "app.json");
      assert.equal(JSON.parse(readFileSync(file, "utf8")).id, app.id, file);
    }
    const devTools = list.filter((app) => app.groups.includes("dev-tools")).map((app) => app.id);
    assert.deepEqual(devTools.sort(), [
      "endue.api-studio",
      "endue.database",
      "endue.docker",
      "endue.docker-studio",
      "endue.git-studio",
      "endue.local-models",
      "endue.network",
      "endue.ports",
      "endue.traffic",
      "endue.usage",
    ]);
  });

  it("refuses an id outside the desk's names, an id twice and a folder without app.json", () => {
    const root = twoApps();
    const out = temp("out");
    const outside = [{ id: "acme.one", folder: "one", groups: [] }];
    assert.throws(() => bake({ root, list: outside, out }), /acme\.one/u);
    const twice = [TWO[0], { ...TWO[0], folder: "two" }];
    assert.throws(() => bake({ root, list: twice, out }), /endue\.one.*twice/u);
    const missing = [{ id: "endue.three", folder: "three", groups: [] }];
    assert.throws(() => bake({ root, list: missing, out }), /apps\/three\/app\.json/u);
  });

  it("refuses a listed folder whose manifest names another id", () => {
    const root = repo({ "apps/one/app.json": manifest("endue.other") });
    const why = /apps\/one\/app\.json.*endue\.other.*endue\.one/u;
    assert.throws(() => bake({ root, list: [TWO[0]], out: temp("out") }), why);
  });
});

describe("release-apps: bake", () => {
  it("bakes the same bytes from the same commit whatever the working tree holds", () => {
    const root = twoApps();
    const first = temp("first");
    bake({ root, list: TWO, out: first });
    git(root, "config", "core.autocrlf", "true");
    writeFileSync(
      join(root, "apps/one/ui/main.js"),
      "export const one = 1;\r\nexport const more = 2;\r\n",
    );
    writeFileSync(join(root, "apps/one/ui/untracked.js"), "export const stray = true;\n");
    writeFileSync(join(root, "apps/two/ui/index.html"), "<p>edited, not committed</p>\n");
    const past = new Date("2001-01-01T00:00:00Z");
    utimesSync(join(root, "apps/two/app.json"), past, past);
    const second = temp("second");
    bake({ root, list: [...TWO].reverse(), out: second });
    const a = bundles(first);
    const b = bundles(second);
    assert.deepEqual(Object.keys(b), Object.keys(a));
    for (const name of Object.keys(a)) assert.ok(a[name].equals(b[name]), name);
    const one = Object.keys(a).find((name) => name.startsWith("endue.one-"));
    assert.ok(!JSON.parse(a[one]).files["ui/untracked.js"], "an untracked file was baked");
  });

  it("writes keys in one order", () => {
    const root = twoApps();
    const out = temp("out");
    bake({ root, list: TWO, out });
    const name = readdirSync(out).find((n) => n.startsWith("endue.one-"));
    const bundle = JSON.parse(readFileSync(join(out, name), "utf8"));
    assert.deepEqual(Object.keys(bundle), ["format", "manifest", "files"]);
    const paths = Object.keys(bundle.files);
    assert.deepEqual(paths, [...paths].sort());
  });

  it("a changed app gets a new name and an unchanged one keeps its own", () => {
    const root = twoApps();
    const before = temp("before");
    bake({ root, list: TWO, out: before });
    writeFileSync(join(root, "apps/one/ui/main.js"), "export const one = 2;\n");
    commit(root, "change one");
    const later = temp("later");
    bake({ root, list: TWO, out: later });
    const [oneA, twoA] = Object.keys(bundles(before));
    const [oneB, twoB] = Object.keys(bundles(later));
    assert.notEqual(oneB, oneA);
    assert.match(oneB, /^endue\.one-[0-9a-f]{64}\.desk-app$/u);
    assert.equal(twoB, twoA);
  });

  it("leaves out tests and dot files, keeps nested folders and binary files", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 255, 13, 10, 128]);
    const root = repo({
      "apps/one/app.json": manifest("endue.one"),
      "apps/one/ui/index.html": "<p>one</p>\n",
      "apps/one/tests/one.test.ts": "test\n",
      "apps/one/ui/tests/deep.test.ts": "test\n",
      "apps/one/.gitignore": "node_modules\n",
      "apps/one/ui/features/.gitattributes": "* -text\n",
      "apps/one/docs/a.md": "# A\n",
      "apps/one/ui/icons/icon.png": png,
    });
    const out = temp("out");
    bake({ root, list: [TWO[0]], out });
    const [name] = readdirSync(out);
    const bundle = JSON.parse(readFileSync(join(out, name), "utf8"));
    assert.equal(bundle.format, "desk-app/1");
    assert.equal(bundle.manifest.id, "endue.one");
    assert.deepEqual(Object.keys(bundle.files), [
      "docs/a.md",
      "ui/icons/icon.png",
      "ui/index.html",
    ]);
    assert.equal(Buffer.from(bundle.files["docs/a.md"], "base64").toString(), "# A\n");
    assert.ok(Buffer.from(bundle.files["ui/icons/icon.png"], "base64").equals(png));
  });

  it("refuses a symbolic link in an app folder", () => {
    const root = twoApps();
    symlinkSync("index.html", join(root, "apps/one/ui/link.html"));
    commit(root, "a link");
    const why = /apps\/one\/ui\/link\.html.*symbolic link/u;
    assert.throws(() => bake({ root, list: TWO, out: temp("out") }), why);
  });

  it("refuses a submodule in an app folder", () => {
    const root = twoApps();
    const head = git(root, "rev-parse", "HEAD").trim();
    git(root, "update-index", "--add", "--cacheinfo", `160000,${head},apps/two/vendor/sub`);
    git(root, "commit", "-q", "--no-gpg-sign", "-m", "a submodule");
    const why = /apps\/two\/vendor\/sub.*submodule/u;
    assert.throws(() => bake({ root, list: TWO, out: temp("out") }), why);
  });

  it("refuses a bundle over 16 MiB and takes one at exactly 16 MiB", () => {
    assert.equal(BUNDLE_MAX, 16 * 1024 * 1024);
    // A file of n bytes is 4 * ceil(n / 3) in base64; the rest of the bundle grows a byte per
    // character of the file's name, so the name lands the bundle on the limit exactly.
    const sized = (extra) => {
      const probe = repo({ "apps/one/app.json": manifest("endue.one"), "apps/one/a.bin": "" });
      const small = temp("small");
      bake({ root: probe, list: [TWO[0]], out: small });
      const overhead = readFileSync(join(small, readdirSync(small)[0])).length - "a.bin".length;
      const room = BUNDLE_MAX - overhead;
      const bytes = 3 * Math.floor((room - 5) / 4);
      const name = `${"a".repeat(room - (4 * bytes) / 3 - 4 + extra)}.bin`;
      return repo({
        "apps/one/app.json": manifest("endue.one"),
        [`apps/one/${name}`]: Buffer.alloc(bytes, 7),
      });
    };
    const exact = temp("exact");
    const listed = bake({ root: sized(0), list: [TWO[0]], out: exact });
    assert.equal(listed["endue.one"].size, BUNDLE_MAX);
    assert.equal(readFileSync(join(exact, readdirSync(exact)[0])).length, BUNDLE_MAX);
    const over = temp("over");
    const why = new RegExp(`endue\\.one.*${BUNDLE_MAX + 1} bytes`, "u");
    assert.throws(() => bake({ root: sized(1), list: [TWO[0]], out: over }), why);
    assert.deepEqual(readdirSync(over), [], "a bundle over the limit was written");
  });

  it("prints the list as specs/update/v0 ReleaseApp entries", () => {
    const root = twoApps();
    const out = temp("out");
    const listed = bake({ root, list: TWO, out });
    assert.deepEqual(Object.keys(listed), ["endue.one", "endue.two"]);
    const validate = releaseApp();
    for (const { id, folder, groups } of TWO) {
      const entry = listed[id];
      assert.equal(entry.url, undefined, "the url is the publishing step's");
      const file = `${id}-${entry.sha256}.desk-app`;
      const bytes = readFileSync(join(out, file));
      assert.equal(entry.sha256, sha256(bytes));
      assert.equal(entry.size, bytes.length);
      const app = JSON.parse(readFileSync(join(root, "apps", folder, "app.json"), "utf8"));
      assert.deepEqual(entry.permissions, app.permissions);
      assert.deepEqual(entry.groups, groups);
      assert.equal(entry.version, app.version);
      assert.equal(entry.name, app.name);
      assert.equal(entry.kind, "app");
      const filled = { ...entry, url: `https://releases.example.test/apps/${file}` };
      assert.ok(validate(filled), JSON.stringify(validate.errors));
    }
  });

  it("names a view app's and a pack's kind as the market does", () => {
    const root = repo({
      "apps/v/app.json": manifest("endue.v", { kind: "view" }),
      "apps/p/app.json": manifest("desk.p", { kind: "pack" }),
    });
    const list = [
      { id: "endue.v", folder: "v", groups: [] },
      { id: "desk.p", folder: "p", groups: [] },
    ];
    const listed = bake({ root, list, out: temp("out") });
    assert.equal(listed["endue.v"].kind, "view");
    assert.equal(listed["desk.p"].kind, "pack");
  });

  it("bakes for a release only the apps that left the installer", () => {
    const off = { "endue.a": false, "endue.b": undefined, "endue.c": true, "endue.d": false };
    const apps = Object.keys(off).map((id) => ({ id, folder: id, installer: off[id] }));
    const files = apps.map((a) => [`apps/${a.id}/app.json`, manifest(a.id)]);
    const root = repo(Object.fromEntries(files));
    const [out, file] = [temp("out"), join(temp("list"), "list.json")];
    writeFileSync(file, JSON.stringify({ carryFrom: "0.6.0-pre.140", apps }));
    const listed = bakeRelease({ root, list: readList(file), carryFrom: readCarryFrom(file), out });
    assert.deepEqual(Object.keys(listed), ["endue.a", "endue.d"]);
    assert.deepEqual(verify(out), Object.keys(listed), "a bundle per listed app, and no other");
    const written = readFileSync(join(out, "official-apps.json"), "utf8");
    assert.deepEqual(JSON.parse(written).apps, listed, "the list beside the bundles");
    const bad = [{ ...apps[0], groups: [], installer: "no" }];
    assert.throws(() => bakeRelease({ root, list: bad, out: temp("bad") }), /endue\.a.*installer/u);
  });

  it("the bake's list says where the carry starts", () => {
    const root = repo({ "apps/one/app.json": manifest("endue.one") });
    const file = join(temp("list"), "list.json");
    const baked = (top, installer = false, out = temp("out")) => {
      const apps = [{ id: "endue.one", folder: "one", installer }];
      writeFileSync(file, JSON.stringify({ ...top, apps }));
      bakeRelease({ root, list: readList(file), carryFrom: readCarryFrom(file), out });
      return JSON.parse(readFileSync(join(out, "official-apps.json"), "utf8"));
    };
    assert.equal(baked({ carryFrom: "0.6.0-pre.140" }).carryFrom, "0.6.0-pre.140");
    assert.throws(() => baked({}), /endue\.one.*carryFrom/u, "an app left without carryFrom");
    for (const carryFrom of ["v0.6.0", "next"]) {
      const why = new RegExp(`carryFrom ${carryFrom}`, "u");
      assert.throws(() => baked({ carryFrom }), why);
      assert.throws(() => baked({ carryFrom }, true), why, "even with every app in the installer");
    }
  });
});

describe("release-apps: verify", () => {
  it("passes a bake and returns its ids", () => {
    const out = temp("out");
    bake({ root: twoApps(), list: TWO, out });
    assert.deepEqual(verify(out), ["endue.one", "endue.two"]);
  });

  it("verify refuses a renamed bundle, a duplicate id and a file that is not an OfficialBundle", () => {
    const root = twoApps();
    const renamed = temp("renamed");
    bake({ root, list: TWO, out: renamed });
    const one = readdirSync(renamed).find((n) => n.startsWith("endue.one-"));
    const wrong = `endue.one-${"0".repeat(64)}.desk-app`;
    renameSync(join(renamed, one), join(renamed, wrong));
    assert.throws(() => verify(renamed), new RegExp(`${wrong}.*digest`, "u"));

    const twice = temp("twice");
    bake({ root, list: TWO, out: twice });
    writeFileSync(join(root, "apps/one/ui/main.js"), "export const one = 3;\n");
    commit(root, "another one");
    bake({ root, list: [TWO[0]], out: twice });
    assert.throws(() => verify(twice), /endue\.one.*twice/u);

    const bad = temp("bad");
    const bytes = Buffer.from(JSON.stringify({ format: "desk-app/1", files: {} }));
    writeFileSync(join(bad, `endue.one-${sha256(bytes)}.desk-app`), bytes);
    assert.throws(() => verify(bad), /not an OfficialBundle/u);

    const notJson = temp("not-json");
    const junk = Buffer.from("not json");
    writeFileSync(join(notJson, `endue.one-${sha256(junk)}.desk-app`), junk);
    assert.throws(() => verify(notJson), /not an OfficialBundle/u);
  });

  it("refuses a bundle whose manifest names another id than its file", () => {
    const out = temp("out");
    bake({ root: twoApps(), list: TWO, out });
    const one = readdirSync(out).find((n) => n.startsWith("endue.one-"));
    const bytes = readFileSync(join(out, one));
    rmSync(join(out, one));
    writeFileSync(join(out, `endue.three-${sha256(bytes)}.desk-app`), bytes);
    assert.throws(() => verify(out), /endue\.three.*endue\.one/u);
  });
});

describe("release-apps: the real apps", () => {
  it("bakes the twenty-nine real apps within the limit", () => {
    const out = temp("real");
    const listed = bake({ root: ROOT, list: readList(), out });
    assert.equal(Object.keys(listed).length, 29);
    const files = readdirSync(out);
    assert.equal(files.length, 29);
    for (const [id, entry] of Object.entries(listed)) {
      assert.ok(entry.size <= BUNDLE_MAX, `${id} is ${entry.size} bytes`);
      assert.ok(files.includes(`${id}-${entry.sha256}.desk-app`), id);
    }
  });

  // Fourteen of the first sixteen leave the installer (#1979); the five added later stay in it for
  // now, and so do endue.ports and endue.traffic, which ask for more than they held at 0.8.1 (#1945),
  // and endue.chat-digest, whose views need grants of its own since ADR 0948 (#2017): a desk
  // updating from it would not carry them. So do the third wave's eight looks, listed since
  // #2003: the five themes and the three design systems. 0.8.1 carries official apps over an
  // update: 0.8.0 did first (#1864), but its release has no files.
  const LEFT = [
    "endue.docker",
    "endue.docker-studio",
    "endue.database",
    "endue.api-studio",
    "endue.projects",
    "endue.network",
    "endue.local-models",
    "endue.knowledge",
    "endue.screens",
    "endue.android-emulator",
    "endue.astronomy",
    "endue.social-studio",
    "endue.image-studio",
    "endue.system-map",
  ];
  const KEPT = [
    "endue.ports",
    "endue.traffic",
    "endue.git-studio",
    "endue.replay",
    "endue.mac-windows",
    "endue.usage",
    "endue.chat-digest",
    "endue.theme-amber",
    "endue.theme-fjord",
    "endue.theme-glass",
    "endue.theme-paper",
    "endue.theme-pebble",
    "endue.design-blueprint",
    "endue.design-compact",
    "endue.design-soft",
  ];

  it("takes fourteen of the first sixteen out of the installer, with 0.8.1 as the stepping stone", () => {
    const list = readList();
    assert.deepEqual(
      list.filter((app) => app.installer === false).map((app) => app.id),
      LEFT,
    );
    assert.deepEqual(
      list.filter((app) => app.installer === true).map((app) => app.id),
      KEPT,
    );
    assert.equal(readCarryFrom(), "0.8.1");
  });

  it("a release bakes the fourteen alone, with carryFrom beside them", () => {
    const dist = temp("dist");
    const listed = bakeRelease({ out: dist });
    assert.deepEqual(Object.keys(listed).sort(), [...LEFT].sort(), "the list as committed");
    const written = JSON.parse(readFileSync(join(dist, "official-apps.json"), "utf8"));
    assert.equal(written.carryFrom, "0.8.1");
    const bundles = readdirSync(dist).filter((name) => name.endsWith(".desk-app"));
    assert.equal(bundles.length, LEFT.length);
    // By the whole name: endue.social's bundles would start like endue.social-studio's.
    const baked = new Set(bundles.map((name) => name.replace(/-[0-9a-f]{64}\.desk-app$/u, "")));
    assert.equal(baked.size, LEFT.length, "a bundle named by id and digest");
    for (const id of KEPT) assert.ok(!baked.has(id), id);
  });
});
