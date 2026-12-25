// Release secrets reach only the steps that sign or write to the bucket, never what installs packages
// or comes from elsewhere, and what holds one runs actions pinned by commit, so a moved tag cannot
// run new code beside them (#816).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (name) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
const RELEASE = [
  "release-build",
  "release-macos",
  "canary",
  "release",
  "release-final",
  "release-cut",
  "rollout",
  "rollback",
];

test("the Apple secrets reach the packaging step only, never the job's environment", () => {
  const build = parse(read("release-build")).jobs.build;
  const steps = build.steps.filter((step) =>
    /secrets\.APPLE_/u.test(JSON.stringify(step.env ?? {})),
  );
  assert.deepEqual(
    steps.map((step) => step.name),
    [
      "Package, sign and notarise endue with cargo-packager",
      "Test installation of each endue app package",
    ],
  );
  const smoke = steps[1].env;
  assert.deepEqual(
    Object.keys(smoke).filter((key) => /APPLE/u.test(key)),
    ["APPLE_SIGNED"],
  );
  assert.match(smoke.APPLE_SIGNED, /secrets\.APPLE_CERTIFICATE != ''/u, "a boolean, not a value");
  assert.doesNotMatch(JSON.stringify(build.env ?? {}), /secrets\./u);
  for (const step of build.steps) {
    assert.doesNotMatch(
      step.run ?? "",
      /APPLE_[A-Z_]*=.*GITHUB_ENV|AuthKey.*GITHUB_ENV/u,
      step.name,
    );
  }
  const pack = steps[0].run;
  assert.match(
    pack,
    /trap 'rm -f "\$APPLE_API_KEY_PATH"' EXIT/u,
    "the key file ends with the step",
  );
  assert.doesNotMatch(pack, /cargo install/u, "the packager is installed without the secrets");
});

test("release workflows run remote actions pinned to a commit", () => {
  for (const name of RELEASE) {
    for (const [, ref] of read(name).matchAll(/^\s*(?:- )?uses: (\S+)/gmu)) {
      if (ref.startsWith("./")) continue;
      assert.match(ref, /@[0-9a-f]{40}$/u, `${name}: ${ref}`);
    }
  }
});

/** Whether `part` of a workflow is handed a secret; `github.token` is none of them. */
const holds = (part, secret = "") => JSON.stringify(part ?? {}).includes(`secrets.${secret}`);

/** How many steps sign, and how many reach the bucket: none escapes the patterns below. */
const [SIGNING, REACHING] = [13, 9];

/** Every step of the release workflows, by a name to say it with. */
const steps = RELEASE.flatMap((name) =>
  Object.entries(parse(read(name)).jobs).flatMap(([id, job]) =>
    (job.steps ?? []).map((step) => ({ at: `${name}: ${id}: ${step.name ?? step.uses}`, step })),
  ),
);

test("no workflow or job holds a secret in its environment", () => {
  for (const name of RELEASE) {
    const { env, jobs } = parse(read(name));
    assert.ok(!holds(env), name);
    for (const [id, job] of Object.entries(jobs)) assert.ok(!holds(job.env), `${name}: ${id}`);
  }
});

test("the updater key goes to the steps that sign and the bucket's keys to those that reach it", () => {
  const signs = /tauri signer sign|publish-upgrade-path\.sh (?:sign|packages|index)\b/u;
  const reaches = /\baws s3|release-publish\.mjs/u;
  for (const { at, step } of steps) {
    const { env = {}, run = "" } = step;
    // A gate asks whether each is set, and hands none to a program.
    if (/for name in [A-Z0-9_ ]+; do/u.test(run)) continue;
    assert.equal("TAURI_SIGNING_PRIVATE_KEY" in env, signs.test(run), `${at}: signs`);
    assert.equal("AWS_SECRET_ACCESS_KEY" in env, reaches.test(run), `${at}: reaches the bucket`);
    assert.equal("ENDPOINT" in env, reaches.test(run), `${at}: names the bucket's host`);
  }
  assert.equal(steps.filter(({ step }) => signs.test(step.run ?? "")).length, SIGNING);
  assert.equal(steps.filter(({ step }) => reaches.test(step.run ?? "")).length, REACHING);
});

test("what installs packages holds no secret", () => {
  for (const { at, step } of steps)
    if (/\b(?:pnpm|npm|cargo) (?:install|i|ci|add)\b/u.test(step.run ?? ""))
      assert.ok(!holds(step), at);
});

test("an action that is handed a secret is pinned to a commit, in every workflow", () => {
  const files = readdirSync(new URL("../.github/workflows/", import.meta.url));
  for (const file of files.filter((name) => name.endsWith(".yml")))
    for (const job of Object.values(parse(read(file.slice(0, -4))).jobs))
      for (const step of job.steps ?? [])
        if (step.uses && !step.uses.startsWith("./") && holds(step))
          assert.match(step.uses, /@[0-9a-f]{40}$/u, `${file}: ${step.uses}`);
});
