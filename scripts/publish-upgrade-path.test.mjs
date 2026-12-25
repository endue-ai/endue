import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { writeBundle, writeList } from "./release-apps.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

// `pnpm --filter @endue-ai/desk-app exec` runs its command in desktop/desk, so a stub that signs from
// there finds only the paths that hold from there.
const pnpm = `#!/bin/bash
cd "${join(root, "desktop/desk")}" || exit 1
file="\${@: -1}"
[ -f "$file" ] || { echo "stub pnpm: no $file in $PWD" >&2; exit 1; }
echo test-signature > "$file.sig"
`;

test("sign writes and signs the upgrade path into a folder named relative to the checkout", (t) => {
  const work = mkdtempSync(join(tmpdir(), "endue-upgrade-path-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const [bin, dist] = [join(work, "bin"), join(work, "dist")];
  mkdirSync(bin);
  mkdirSync(dist);
  writeFileSync(join(bin, "pnpm"), pnpm);
  chmodSync(join(bin, "pnpm"), 0o755);
  const name = "endue_0.5.0_linux-x86_64.deb";
  writeFileSync(join(dist, name), "package");
  writeFileSync(join(dist, `${name}.sig`), "test-signature");
  // As release-build.yml passes it: a path relative to the checkout, not to desktop/desk.
  const out = relative(root, join(work, "upgrade-path"));
  const args = ["scripts/publish-upgrade-path.sh", "sign", dist, "0.5.0", "c46d12b", "", out];
  const run = spawnSync("bash", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  assert.equal(run.status, 0, run.stderr);
  for (const file of [
    "release.json",
    "release.json.sig",
    "UPGRADE_PATH.json",
    "UPGRADE_PATH.json.sig",
  ]) {
    assert.ok(existsSync(join(work, "upgrade-path", file)), `${file} was not written`);
  }
});

// `gh` as the publishing jobs run it: each call logged, one line each.
const gh = `#!/bin/bash
echo "$*" >> "$GH_LOG"
`;

test("attaches the bundles before release.json in packages, signed and manual", (t) => {
  const work = mkdtempSync(join(tmpdir(), "endue-upgrade-path-apps-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const [bin, dist, plain, log] = ["bin", "dist", "plain", "gh.log"].map((p) => join(work, p));
  for (const folder of [bin, dist, plain]) mkdirSync(folder);
  for (const [name, text] of [
    ["pnpm", pnpm],
    ["gh", gh],
  ]) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  const deb = "endue_0.5.0_linux-x86_64.deb";
  for (const folder of [dist, plain]) {
    writeFileSync(join(folder, deb), "package");
    writeFileSync(join(folder, `${deb}.sig`), "test-signature");
  }
  const manifest = { id: "endue.ports", name: "Ports", version: "1.0.0", kind: "ui" };
  const [bundle] = writeList(dist, [writeBundle(dist, { manifest, files: {} }, [])], "0.5.0-pre.1");
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GITHUB_REPOSITORY: "endue-ai/endue",
    GH_LOG: log,
  };
  /** The script run with `args`: the files of each `gh release upload`, by name, in order. */
  const uploads = (...args) => {
    writeFileSync(log, "");
    const run = spawnSync("bash", ["scripts/publish-upgrade-path.sh", ...args], {
      cwd: root,
      encoding: "utf8",
      env,
    });
    assert.equal(run.status, 0, run.stderr);
    return readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((call) => {
        const words = call.split(" ");
        assert.deepEqual(words.slice(0, 3), ["release", "upload", "v0.5.0"], call);
        assert.deepEqual(words.slice(-3), ["--clobber", "--repo", "endue-ai/endue"], call);
        return words.slice(3, -3).map((file) => basename(file));
      });
  };
  const packages = [[deb, `${deb}.sig`], [bundle.name], ["release.json.sig"], ["release.json"]];
  const path = [["UPGRADE_PATH.json.sig"], ["UPGRADE_PATH.json"]];
  assert.deepEqual(uploads("packages", dist, "0.5.0", "c46d12b", ""), packages);
  assert.deepEqual(uploads("manual", dist, "0.5.0", "c46d12b", ""), [...packages, ...path]);
  const signed = join(work, "signed");
  assert.deepEqual(uploads("sign", dist, "0.5.0", "c46d12b", "", signed), []);
  const release = JSON.parse(readFileSync(join(signed, "release.json"), "utf8"));
  assert.equal(
    release.desk.apps["endue.ports"].url,
    `https://github.com/endue-ai/endue/releases/download/v0.5.0/${bundle.name}`,
  );
  assert.deepEqual(uploads("signed", dist, "0.5.0", signed), [...packages, ...path]);
  // Without a bundle in dist, what a tag gets is what it got before.
  const before = [[deb, `${deb}.sig`], ["release.json.sig"], ["release.json"]];
  assert.deepEqual(uploads("packages", plain, "0.5.0", "c46d12b", ""), before);
  assert.deepEqual(uploads("manual", plain, "0.5.0", "c46d12b", ""), [...before, ...path]);
});
