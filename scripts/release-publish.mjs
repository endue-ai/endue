#!/usr/bin/env node
// Upload to R2 in the order that keeps every listed build whole (ADR 0054): a release's artifacts
// with their signatures, then SHA256SUMS, then release.json with its signature; a channel index
// only after the release it lists. Builds never change once uploaded (immutable caching); indexes
// are cached for a minute. Uploads go through the S3 API (`aws s3`) at the R2 endpoint.
// Official bundles (ADR 0860) go to <prefix>/apps/<id>-<sha256>.desk-app after the packages and
// before release.json; one the bucket already holds is skipped (`aws s3api head-object`, asked for
// every bundle before anything is uploaded). Removing a build never reaches <prefix>/apps/.
//   node scripts/release-publish.mjs release <dist> --version V   [common]
//   node scripts/release-publish.mjs index <index.json> --channel C   [common]
//   node scripts/release-publish.mjs remove --version V   [common]
//   common: --bucket B --endpoint URL [--prefix desk] [--dry-run]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { APPS_LIST, BUNDLE, checkNames, downloadNames } from "./release-manifest.mjs";

export const IMMUTABLE = "public, max-age=31536000, immutable";
export const SHORT = "public, max-age=60";

const TYPES = [
  [/\.json$/u, "application/json"],
  [/\.sig$/u, "text/plain; charset=utf-8"],
  [/SHA256SUMS$/u, "text/plain; charset=utf-8"],
  [/\.tar\.gz$/u, "application/gzip"],
  [/\.exe$/u, "application/vnd.microsoft.portable-executable"],
  [/\.deb$/u, "application/vnd.debian.binary-package"],
  [/\.rpm$/u, "application/x-rpm"],
  [/\.dmg$/u, "application/x-apple-diskimage"],
];

export function contentType(name) {
  return TYPES.find(([pattern]) => pattern.test(name))?.[1] ?? "application/octet-stream";
}

const step = (file, key, cacheControl) => ({
  file,
  key,
  cacheControl,
  contentType: contentType(file),
});

/** A release folder's uploads, in order. `names` are the folder's file names. */
export function releasePlan({ dist, names, version, prefix = "desk" }) {
  if (!names.includes("release.json") || !names.includes("release.json.sig")) {
    throw new Error("the release folder needs release.json and release.json.sig");
  }
  checkNames(names, version);
  const key = (name) => `${prefix}/releases/${version}/${name}`;
  const at = (name) => step(join(dist, name), key(name), IMMUTABLE);
  // The bake's list is not uploaded: release.json carries it.
  const special = new Set(["release.json", "release.json.sig", "SHA256SUMS", APPS_LIST]);
  const bundles = names.filter((n) => BUNDLE.test(n)).sort();
  const artifacts = names
    .filter((n) => !n.endsWith(".sig") && !special.has(n) && !BUNDLE.test(n))
    .sort();
  const plan = [];
  for (const name of artifacts) {
    plan.push(at(name));
    if (names.includes(`${name}.sig`)) plan.push(at(`${name}.sig`));
  }
  // A bundle's key holds its digest: one the bucket holds is the same file (`once`).
  for (const name of bundles)
    plan.push({ ...step(join(dist, name), `${prefix}/apps/${name}`, IMMUTABLE), once: true });
  if (names.includes("SHA256SUMS")) plan.push(at("SHA256SUMS"));
  plan.push(at("release.json.sig"), at("release.json"));
  return plan;
}

/** A channel index's uploads: the signature, then the index. */
export function indexPlan({ index, channel, prefix = "desk" }) {
  const key = `${prefix}/channels/${channel}/index.json`;
  return [step(`${index}.sig`, `${key}.sig`, SHORT), step(index, key, SHORT)];
}

/** The `aws` arguments that upload one step. */
export function upload(stepToRun, { bucket, endpoint }) {
  return [
    "s3",
    "cp",
    stepToRun.file,
    `s3://${bucket}/${stepToRun.key}`,
    "--endpoint-url",
    endpoint,
    "--cache-control",
    stepToRun.cacheControl,
    "--content-type",
    stepToRun.contentType,
    "--only-show-errors",
  ];
}

/** The `aws` arguments that ask whether the bucket holds `key`. */
export function lookup(key, { bucket, endpoint }) {
  return ["s3api", "head-object", "--bucket", bucket, "--key", key, "--endpoint-url", endpoint];
}

/** Whether the bucket holds `key`: yes, no (S3's 404), or an error that stops the release. */
function held(key, target) {
  const answer = spawnSync("aws", lookup(key, target), { encoding: "utf8" });
  if (answer.status === 0) return true;
  const said = `${answer.stderr ?? ""}${answer.error?.message ?? ""}`.trim();
  if (/\((?:404|NoSuchKey)\)|Not Found/u.test(said)) return false;
  throw new Error(`cannot tell whether the bucket holds ${key}: ${said}`);
}

/** The `aws` arguments that remove one release's folder. */
export function removal(version, { bucket, endpoint, prefix = "desk" }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/u.test(version))
    throw new Error(`not a version: ${version}`);
  const folder = `s3://${bucket}/${prefix}/releases/${version}/`;
  return ["s3", "rm", folder, "--recursive", "--endpoint-url", endpoint, "--only-show-errors"];
}

function main([command, ...args]) {
  const value = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const need = (name) => value(name) ?? fail(`${name} is missing`);
  const target = {
    bucket: need("--bucket"),
    endpoint: need("--endpoint"),
    prefix: value("--prefix") ?? "desk",
  };
  const run = (argv, summary) => {
    console.log(summary);
    if (!args.includes("--dry-run")) execFileSync("aws", argv, { stdio: "inherit" });
  };
  if (command === "release") {
    const dist = args[0];
    if (!dist || !existsSync(dist)) fail("the release folder is missing");
    const plan = releasePlan({
      dist,
      names: downloadNames(dist, need("--version")),
      version: need("--version"),
      prefix: target.prefix,
    });
    // Every bundle is looked up before anything is uploaded, so a lookup that fails uploads nothing.
    const skip = new Set(plan.filter((s) => s.once && held(s.key, target)).map((s) => s.key));
    for (const s of plan) {
      const name = s.key.split("/").at(-1);
      if (skip.has(s.key)) console.log(`skip ${name}: already on the bucket`);
      else run(upload(s, target), `upload ${name}`);
    }
  } else if (command === "index") {
    for (const s of indexPlan({
      index: args[0],
      channel: need("--channel"),
      prefix: target.prefix,
    })) {
      run(upload(s, target), `upload ${s.key.split("/").at(-1)}`);
    }
  } else if (command === "remove") {
    run(removal(need("--version"), target), `remove release ${need("--version")}`);
  } else {
    fail("usage: release-publish.mjs release|index|remove ...");
  }
}

function fail(message) {
  throw new Error(message);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`release-publish: ${error.message}`);
    process.exit(1);
  }
}
