import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  contentType,
  IMMUTABLE,
  indexPlan,
  releasePlan,
  removal,
  SHORT,
  upload,
} from "./release-publish.mjs";

const NAMES = [
  "release.json",
  "endue-desk_0.2.0_linux-x86_64.deb.sig",
  "SHA256SUMS",
  "endue-desk_0.2.0_darwin-aarch64.dmg",
  "release.json.sig",
  "endue-desk_0.2.0_linux-x86_64.deb",
  "endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
  "endue-desk_0.2.0_darwin-aarch64.app.tar.gz.sig",
];

const BUNDLES = [`endue.one-${"a".repeat(64)}.desk-app`, `desk.two-${"b".repeat(64)}.desk-app`];
const SCRIPT = fileURLToPath(new URL("release-publish.mjs", import.meta.url));

// `aws` as the release jobs run it: every call logged; `s3api head-object` finds a key that holds
// AWS_FOUND, answers any other with S3's 404, or with a 403 when AWS_BROKEN is set.
const AWS = `#!/bin/sh
echo "$*" >> "$AWS_LOG"
[ "$1" = s3api ] || exit 0
if [ -n "$AWS_FOUND" ]; then case "$*" in *"$AWS_FOUND"*) exit 0 ;; esac; fi
if [ -n "$AWS_BROKEN" ]; then echo "An error occurred (403) when calling the HeadObject operation: Forbidden" >&2; exit 254; fi
echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2
exit 254
`;

/** `release-publish.mjs release` on a release folder holding `names`, with a stub `aws`. */
function publish(t, names, env = {}, extra = []) {
  const work = mkdtempSync(join(tmpdir(), "release-publish-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const [bin, dist, log] = [join(work, "bin"), join(work, "dist"), join(work, "aws.log")];
  mkdirSync(bin);
  mkdirSync(dist);
  writeFileSync(join(bin, "aws"), AWS);
  chmodSync(join(bin, "aws"), 0o755);
  for (const name of names) writeFileSync(join(dist, name), name);
  writeFileSync(log, "");
  const args = [
    "release",
    dist,
    "--version",
    "0.2.0",
    "--bucket",
    "b",
    "--endpoint",
    "https://e.test",
  ];
  const run = spawnSync(process.execPath, [SCRIPT, ...args, ...extra], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, AWS_LOG: log, ...env },
  });
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean);
  const copied = calls
    .filter((call) => call.startsWith("s3 cp "))
    .map((call) => call.split(" ")[3].replace("s3://b/", ""));
  return { run, calls, copied };
}

describe("release-publish", () => {
  it("refuses unlisted files before any release upload without printing their names", () => {
    const files = ["release.json", "release.json.sig", "endue_0.4.0_linux-x86_64.deb"];
    for (const extra of [
      "endue-fixture.txt",
      "endue_0.4.0_local.fixture",
      "endue_0.4.0_linux-x86_64.AppImage.sig",
    ]) {
      assert.throws(
        () => releasePlan({ dist: "dist", names: [...files, extra], version: "0.4.0" }),
        { message: "Unexpected or unpaired file in release folder." },
      );
    }
  });

  it("uploads artifacts with their signatures, then the sums, then release.json", () => {
    const plan = releasePlan({ dist: "dist", names: NAMES, version: "0.2.0" });
    assert.deepEqual(
      plan.map((s) => s.key.replace("desk/releases/0.2.0/", "")),
      [
        "endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
        "endue-desk_0.2.0_darwin-aarch64.app.tar.gz.sig",
        "endue-desk_0.2.0_darwin-aarch64.dmg",
        "endue-desk_0.2.0_linux-x86_64.deb",
        "endue-desk_0.2.0_linux-x86_64.deb.sig",
        "SHA256SUMS",
        "release.json.sig",
        "release.json",
      ],
    );
    assert.ok(plan.every((s) => s.cacheControl === IMMUTABLE));
    assert.equal(plan[0].file, join("dist", "endue-desk_0.2.0_darwin-aarch64.app.tar.gz"));
    assert.throws(
      () => releasePlan({ dist: "dist", names: ["a.deb"], version: "0.2.0" }),
      /release\.json/u,
    );
  });

  it("an index goes up after its release, cached for a minute", () => {
    const plan = indexPlan({ index: "canary.json", channel: "canary" });
    assert.deepEqual(
      plan.map((s) => [s.file, s.key, s.cacheControl]),
      [
        ["canary.json.sig", "desk/channels/canary/index.json.sig", SHORT],
        ["canary.json", "desk/channels/canary/index.json", SHORT],
      ],
    );
  });

  it("speaks the S3 API at the R2 endpoint with a type per file", () => {
    const target = {
      bucket: "endue-desk-releases",
      endpoint: "https://acct.r2.cloudflarestorage.com",
    };
    const [first] = releasePlan({ dist: "dist", names: NAMES, version: "0.2.0" });
    assert.deepEqual(upload(first, target), [
      "s3",
      "cp",
      join("dist", "endue-desk_0.2.0_darwin-aarch64.app.tar.gz"),
      "s3://endue-desk-releases/desk/releases/0.2.0/endue-desk_0.2.0_darwin-aarch64.app.tar.gz",
      "--endpoint-url",
      "https://acct.r2.cloudflarestorage.com",
      "--cache-control",
      IMMUTABLE,
      "--content-type",
      "application/gzip",
      "--only-show-errors",
    ]);
    assert.equal(contentType("release.json"), "application/json");
    assert.equal(contentType("endue-desk_0.2.0_linux-x86_64.AppImage"), "application/octet-stream");
    assert.deepEqual(removal("0.2.1-pre.3", target).slice(0, 4), [
      "s3",
      "rm",
      "s3://endue-desk-releases/desk/releases/0.2.1-pre.3/",
      "--recursive",
    ]);
    assert.throws(() => removal("../", target), /not a version/u);
  });

  it("uploads bundles under desk/apps after the packages and before release.json", () => {
    const names = [...NAMES, ...BUNDLES, "official-apps.json"];
    const plan = releasePlan({ dist: "dist", names, version: "0.2.0" });
    const at = (name) => `desk/releases/0.2.0/${name}`;
    assert.deepEqual(
      plan.map((s) => s.key),
      [
        at("endue-desk_0.2.0_darwin-aarch64.app.tar.gz"),
        at("endue-desk_0.2.0_darwin-aarch64.app.tar.gz.sig"),
        at("endue-desk_0.2.0_darwin-aarch64.dmg"),
        at("endue-desk_0.2.0_linux-x86_64.deb"),
        at("endue-desk_0.2.0_linux-x86_64.deb.sig"),
        `desk/apps/${BUNDLES[1]}`,
        `desk/apps/${BUNDLES[0]}`,
        at("SHA256SUMS"),
        at("release.json.sig"),
        at("release.json"),
      ],
      "the list stays in the folder: release.json carries it",
    );
    const bundle = plan.find((s) => s.key.endsWith(BUNDLES[0]));
    assert.equal(bundle.file, join("dist", BUNDLES[0]));
    assert.equal(bundle.cacheControl, IMMUTABLE);
    const other = releasePlan({ dist: "dist", names, version: "0.2.0", prefix: "staging" });
    assert.ok(other.some((s) => s.key === `staging/apps/${BUNDLES[0]}`));
  });

  it("skips a bundle the bucket already holds", (t) => {
    const names = [...NAMES, ...BUNDLES, "official-apps.json"];
    const found = publish(t, names, { AWS_FOUND: BUNDLES[0] });
    assert.equal(found.run.status, 0, found.run.stderr);
    assert.match(found.run.stdout, new RegExp(`skip ${BUNDLES[0]}: already on the bucket`, "u"));
    assert.ok(!found.copied.includes(`desk/apps/${BUNDLES[0]}`), "uploaded again");
    assert.ok(found.copied.includes(`desk/apps/${BUNDLES[1]}`), "a missing bundle not uploaded");
    assert.equal(found.copied.at(-1), "desk/releases/0.2.0/release.json");
    const heads = found.calls.filter((call) => call.startsWith("s3api head-object"));
    assert.deepEqual(
      heads.map((call) => call.split(" ")[5]),
      BUNDLES.map((name) => `desk/apps/${name}`).reverse(),
    );

    const missing = publish(t, names);
    assert.equal(missing.run.status, 0, missing.run.stderr);
    assert.deepEqual(
      missing.copied.filter((key) => key.startsWith("desk/apps/")),
      [`desk/apps/${BUNDLES[1]}`, `desk/apps/${BUNDLES[0]}`],
    );

    const broken = publish(t, names, { AWS_BROKEN: "1" });
    assert.notEqual(broken.run.status, 0);
    assert.match(broken.run.stderr, /403/u);
    assert.deepEqual(broken.copied, [], "a plan that cannot tell uploaded something");

    const dry = publish(t, names, { AWS_FOUND: BUNDLES[0] }, ["--dry-run"]);
    assert.equal(dry.run.status, 0, dry.run.stderr);
    assert.match(dry.run.stdout, new RegExp(`skip ${BUNDLES[0]}`, "u"));
    assert.match(dry.run.stdout, new RegExp(`upload ${BUNDLES[1]}`, "u"));
    assert.deepEqual(dry.copied, [], "a dry run uploads nothing");

    const plain = publish(t, NAMES);
    assert.equal(plain.run.status, 0, plain.run.stderr);
    assert.ok(!plain.calls.some((call) => call.startsWith("s3api")), "no bundle, no lookup");
    assert.equal(plain.copied.length, 8);
  });

  it("removing a version never touches desk/apps", () => {
    const target = { bucket: "b", endpoint: "https://e.test" };
    for (const version of ["0.2.1-pre.3", "0.5.0"]) {
      const argv = removal(version, target);
      assert.equal(argv[2], `s3://b/desk/releases/${version}/`);
      assert.ok(!argv.some((arg) => arg.includes("/apps")), argv.join(" "));
    }
    for (const version of ["apps", "../apps", "0.2.0/../../apps", "0.2.0/"])
      assert.throws(() => removal(version, target), /not a version/u, version);
    const run = spawnSync(
      process.execPath,
      [
        SCRIPT,
        "remove",
        "--version",
        "0.2.0",
        "--bucket",
        "b",
        "--endpoint",
        "https://e.test",
        "--dry-run",
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "remove release 0.2.0\n");
  });
});
