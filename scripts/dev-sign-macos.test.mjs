// scripts/dev-sign-macos.sh (#1174): the development app signed so macOS keeps the permissions given
// to it across rebuilds. Ad-hoc signing runs the real codesign on a miniature bundle (macOS); the
// identity paths run fake `codesign` and `security` first on PATH, which write down every call, so no
// keychain, trust setting or search list of the machine is touched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const SIGN = join(ROOT, "scripts/dev-sign-macos.sh");
const NAME = "endue Desk Development";
const KEYCHAIN = "Library/Keychains/endue-desk-development.keychain-db";
const mac = process.platform === "darwin" ? false : "codesign is macOS's";
const missing = spawnSync("just", ["--version"]).error;
const noJust = missing ? `just is not installed (${missing.message})` : false;

/** A miniature `endue.app`: a copy of /usr/bin/true as the desk, its Info.plist, a link to apps. */
function bundle(dir) {
  const app = join(dir, "endue.app");
  const contents = join(app, "Contents");
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  mkdirSync(join(contents, "Resources"), { recursive: true });
  writeFileSync(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>` +
      `<key>CFBundleExecutable</key><string>endue-desk</string>` +
      `<key>CFBundleIdentifier</key><string>ai.endue.desktop.test</string>` +
      `<key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`,
  );
  copyFileSync("/usr/bin/true", join(contents, "MacOS/endue-desk"));
  mkdirSync(join(dir, "apps"));
  symlinkSync("../../../apps", join(contents, "Resources/apps"));
  return app;
}

// The fakes: each call is one line, the tool's name and its arguments split by tabs.
const FAKE_CODESIGN = `#!/usr/bin/env bash
printf 'codesign' >>"$FAKE_LOG"; printf '\\t%s' "$@" >>"$FAKE_LOG"; printf '\\n' >>"$FAKE_LOG"
[ -n "\${FAKE_CODESIGN_FAILS:-}" ] && { echo "fake codesign: no identity found" >&2; exit 1; }
# Until trust is set, and the search list when asked (the fake security leaves a mark for each),
# an identity in a keychain does not sign.
for arg in "$@"; do
  if [ "$arg" = "--keychain" ] && [ -n "\${FAKE_NEEDS_TRUST:-}" ] && [ ! -f "$FAKE_TRUSTED" ]; then
    echo "fake codesign: no identity found" >&2; exit 1
  fi
  if [ "$arg" = "--keychain" ] && [ -n "\${FAKE_NEEDS_SEARCH:-}" ] && [ ! -f "$FAKE_SEARCHED" ]; then
    echo "fake codesign: no identity found" >&2; exit 1
  fi
done
exit 0
`;
const FAKE_SECURITY = `#!/usr/bin/env bash
printf 'security' >>"$FAKE_LOG"; printf '\\t%s' "$@" >>"$FAKE_LOG"; printf '\\n' >>"$FAKE_LOG"
case "$1" in
  create-keychain) mkdir -p "$(dirname "\${@: -1}")"; : >"\${@: -1}" ;;
  add-trusted-cert) : >"$FAKE_TRUSTED" ;;
  find-certificate) printf -- '-----BEGIN CERTIFICATE-----\\nAA==\\n-----END CERTIFICATE-----\\n' ;;
  list-keychains)
    if [ "$#" -eq 3 ]; then echo '    "/fake/login.keychain-db"'; else : >"$FAKE_SEARCHED"; fi ;;
esac
exit 0
`;

/** A HOME and a bin of fakes; `run` runs the script there and returns its output and the calls. */
function sandbox({ keychain = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dev-sign-"));
  const home = join(dir, "home");
  const bin = join(dir, "bin");
  mkdirSync(home);
  mkdirSync(bin);
  for (const [name, text] of [
    ["codesign", FAKE_CODESIGN],
    ["security", FAKE_SECURITY],
  ]) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  if (keychain) {
    mkdirSync(join(home, "Library/Keychains"), { recursive: true });
    writeFileSync(join(home, KEYCHAIN), "");
  }
  const log = join(dir, "calls.log");
  const run = (args, env = {}) => {
    writeFileSync(log, "");
    const out = sh(args, {
      HOME: home,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_LOG: log,
      FAKE_TRUSTED: join(dir, "trusted"),
      FAKE_SEARCHED: join(dir, "searched"),
      ...env,
    });
    const calls = readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"));
    return { ...out, calls };
  };
  return { dir, home, run, app: bundle(dir), keychain: join(home, KEYCHAIN) };
}

/** The script with the caller's environment less its own signing variables. */
function sh(args, env = {}) {
  const clean = { ...process.env };
  for (const name of Object.keys(clean))
    if (name.startsWith("APPLE_") || name.startsWith("DESK_")) delete clean[name];
  const run = spawnSync("bash", [SIGN, ...args], { encoding: "utf8", env: { ...clean, ...env } });
  return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

const named = (calls, tool, first) => calls.filter((c) => c[0] === tool && c[1] === first);
const signings = (calls) => calls.filter((c) => c[0] === "codesign");

describe("dev-sign-macos", () => {
  it("ad-hoc without an identity, the bundle is sealed under its identifier and the build says how to keep the permissions", {
    skip: mac,
  }, () => {
    const dir = mkdtempSync(join(tmpdir(), "dev-sign-"));
    try {
      const home = join(dir, "home");
      mkdirSync(home);
      const app = bundle(dir);
      const { code, out } = sh(["app", app], { HOME: home });
      assert.equal(code, 0, out);
      assert.match(out, /just dev-signing/u);
      const shown = spawnSync("codesign", ["-dv", app], { encoding: "utf8" });
      assert.equal(shown.status, 0, shown.stderr);
      assert.match(shown.stderr, /^Identifier=ai\.endue\.desktop\.test$/mu);
      assert.match(shown.stderr, /^Info\.plist entries=\d+$/mu);
      assert.match(shown.stderr, /^Sealed Resources version=2/mu);
      assert.doesNotMatch(shown.stderr, /runtime/u, "no hardened runtime in a development build");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("DESK_SIGNING_IDENTITY signs with that identity", () => {
    const box = sandbox({ keychain: true });
    try {
      const identity = "Apple Development: Example (TEAM123456)";
      const { code, out, calls } = box.run(["app", box.app], { DESK_SIGNING_IDENTITY: identity });
      assert.equal(code, 0, out);
      const [sign, ...more] = signings(calls);
      assert.equal(more.length, 0, "codesign runs once");
      const args = sign.slice(1);
      assert.equal(args.at(-1), box.app);
      assert.ok(args.includes("--force"));
      assert.equal(args[args.indexOf("--sign") + 1], identity);
      assert.ok(args.includes("--timestamp=none"));
      for (const absent of [
        "--options",
        "-o",
        "--entitlements",
        "-r",
        "--requirements",
        "--keychain",
      ])
        assert.ok(!args.includes(absent), `codesign got ${absent}`);
      assert.equal(named(calls, "security", "unlock-keychain").length, 0);
      assert.match(out, new RegExp(identity.replace(/[()]/gu, "\\$&"), "u"));
    } finally {
      rmSync(box.dir, { recursive: true, force: true });
    }
  });

  it("the development identity signs once just dev-signing made it", () => {
    const box = sandbox({ keychain: true });
    try {
      const { code, out, calls } = box.run(["app", box.app]);
      assert.equal(code, 0, out);
      const unlocks = named(calls, "security", "unlock-keychain");
      assert.equal(unlocks.length, 1);
      assert.equal(unlocks[0].at(-1), box.keychain);
      const [sign, ...more] = signings(calls);
      assert.equal(more.length, 0);
      const args = sign.slice(1);
      assert.equal(args[args.indexOf("--sign") + 1], NAME);
      assert.equal(args[args.indexOf("--keychain") + 1], box.keychain);
      assert.ok(!args.includes("-r") && !args.includes("--options"));
      assert.equal(args.at(-1), box.app);
      assert.match(out, /keeps? (its|the) permissions/u);
    } finally {
      rmSync(box.dir, { recursive: true, force: true });
    }
  });

  it("a failed signature fails the build", () => {
    const box = sandbox({ keychain: true });
    try {
      const { code, out } = box.run(["app", box.app], { FAKE_CODESIGN_FAILS: "1" });
      assert.notEqual(code, 0);
      assert.match(out, /just dev-signing/u);
    } finally {
      rmSync(box.dir, { recursive: true, force: true });
    }
  });

  it("setup makes the identity once", { skip: mac }, () => {
    const box = sandbox();
    try {
      const first = box.run(["setup"], { FAKE_NEEDS_TRUST: "1" });
      assert.equal(first.code, 0, first.out);
      assert.ok(existsSync(box.keychain), "the development keychain is made");
      const created = named(first.calls, "security", "create-keychain");
      assert.equal(created.length, 1);
      assert.equal(created[0].at(-1), box.keychain);
      const imports = named(first.calls, "security", "import");
      assert.equal(imports.length, 1);
      assert.equal(imports[0][imports[0].indexOf("-T") + 1], "/usr/bin/codesign");
      assert.equal(imports[0][imports[0].indexOf("-k") + 1], box.keychain);
      const trusted = named(first.calls, "security", "add-trusted-cert");
      assert.equal(trusted.length, 1);
      assert.equal(trusted[0][trusted[0].indexOf("-p") + 1], "codeSign");
      const searched = named(first.calls, "security", "list-keychains").filter((c) =>
        c.includes("-s"),
      );
      assert.equal(
        searched.length,
        0,
        "the search list is left alone when codesign signs without it",
      );

      const again = box.run(["setup"], { FAKE_NEEDS_TRUST: "1" });
      assert.equal(again.code, 0, again.out);
      for (const step of ["create-keychain", "import", "add-trusted-cert"])
        assert.equal(named(again.calls, "security", step).length, 0, `ran ${step} again`);
      assert.match(again.out, new RegExp(NAME, "u"));
    } finally {
      rmSync(box.dir, { recursive: true, force: true });
    }
  });

  it("setup adds the keychain to the search list when codesign looks only there", {
    skip: mac,
  }, () => {
    const box = sandbox();
    try {
      const { code, out, calls } = box.run(["setup"], {
        FAKE_NEEDS_TRUST: "1",
        FAKE_NEEDS_SEARCH: "1",
      });
      assert.equal(code, 0, out);
      assert.equal(named(calls, "security", "add-trusted-cert").length, 1);
      const searched = named(calls, "security", "list-keychains").filter((c) => c.includes("-s"));
      assert.equal(searched.length, 1, "the keychain is added to the search list once");
      const list = searched[0].slice(searched[0].indexOf("-s") + 1);
      assert.deepEqual(
        list,
        ["/fake/login.keychain-db", box.keychain],
        "the keychains already listed stay first",
      );
    } finally {
      rmSync(box.dir, { recursive: true, force: true });
    }
  });
});

describe("the justfile", { skip: noJust }, () => {
  const dryRun = (recipe) => {
    const run = spawnSync(
      "just",
      ["--justfile", join(ROOT, "justfile"), "--dry-run", "--no-deps", recipe],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    return `${run.stdout}${run.stderr}`;
  };

  it("build-shell signs the app it built, and dev-signing runs setup", () => {
    const lines = dryRun("build-shell").split("\n");
    const bundled = lines.findIndex((line) => line.includes('desk-shell-bundle" target/bundle'));
    const signed = lines.findIndex((line) =>
      line.includes("scripts/dev-sign-macos.sh app target/bundle/endue.app"),
    );
    assert.ok(bundled >= 0, "build-shell assembles the bundle");
    assert.ok(signed > bundled, "build-shell signs the bundle after assembling it");
    assert.match(dryRun("dev-signing"), /scripts\/dev-sign-macos\.sh setup/u);
  });
});
