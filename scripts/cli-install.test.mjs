// Putting the endue command on PATH (ADR 0446): the activator's startup-file line and its hand-over
// between endue CLIs, the CLI-only installer against a folder of release downloads, and the smokes,
// which install in a home of their own (#1041).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { PACKAGER, ROOT } from "./cef-package/config.mjs";

const unix = { skip: process.platform === "win32" };
const ACTIVATE = join(PACKAGER, "cli/activate");
const INSTALL = join(PACKAGER, "cli/install-cli.sh");
const SYSTEM_PATH = "/usr/bin:/bin";

function scratch(prefix) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A CLI folder like the app's: endue and desk that print their name, and an activator. */
function cliFolder(dir, activator = readFileSync(ACTIVATE)) {
  mkdirSync(dir, { recursive: true });
  for (const name of ["endue", "desk"])
    writeFileSync(join(dir, name), `#!/bin/sh\necho ${dir}/${name}\n`, { mode: 0o755 });
  writeFileSync(join(dir, "activate"), activator, { mode: 0o755 });
  return dir;
}

function activate(cli, args, env) {
  return spawnSync("/bin/sh", [join(cli, "activate"), ...args], { encoding: "utf8", env });
}

describe("activate", unix, () => {
  it("names the bin folder once in the startup file of the person's shell", () => {
    const home = scratch("endue-profile-");
    const cli = cliFolder(join(home, "app/cli"));
    const files = {
      "/bin/zsh": ".zshenv",
      "/usr/local/bin/fish": ".config/fish/conf.d/endue.fish",
      "/bin/bash": process.platform === "darwin" ? ".bash_profile" : ".bashrc",
      "/bin/dash": ".profile",
    };
    writeFileSync(join(home, ".zshenv"), "export EDITOR=vi");
    for (const [shell, file] of Object.entries(files)) {
      const env = { HOME: home, SHELL: shell, PATH: SYSTEM_PATH };
      const first = activate(cli, ["--profile"], env);
      assert.equal(first.status, 0, first.stderr);
      const written = readFileSync(join(home, file), "utf8");
      assert.ok(written.includes("$HOME/.local/bin"), `${file}: ${written}`);
      assert.equal(activate(cli, ["--profile"], env).status, 0);
      assert.equal(readFileSync(join(home, file), "utf8"), written, `${file} grew`);
    }
    const zshenv = readFileSync(join(home, ".zshenv"), "utf8");
    assert.ok(zshenv.startsWith("export EDITOR=vi\n# endue CLI:"), zshenv);
    // The line works in any POSIX shell, and adds the folder once.
    const sourced = spawnSync(
      "/bin/sh",
      ["-c", '. "$HOME/.zshenv"; . "$HOME/.zshenv"; echo "$PATH"; endue'],
      { encoding: "utf8", env: { HOME: home, PATH: SYSTEM_PATH } },
    );
    const [path, ran] = sourced.stdout.trim().split("\n");
    assert.equal(path, `${home}/.local/bin:${SYSTEM_PATH}`);
    assert.equal(ran, `${cli}/endue`);
  });

  it("writes nothing when PATH has the folder, or without --profile", () => {
    const home = scratch("endue-noprofile-");
    const cli = cliFolder(join(home, "cli"));
    const bin = join(home, ".local/bin");
    const env = { HOME: home, SHELL: "/bin/zsh", PATH: `${bin}:${SYSTEM_PATH}` };
    assert.equal(activate(cli, ["--profile"], env).status, 0);
    assert.equal(activate(cli, [], { ...env, PATH: SYSTEM_PATH }).status, 0);
    assert.ok(!existsSync(join(home, ".zshenv")));
    const odd = activate(cli, ["--profile", join(home, "$bin")], { ...env, PATH: SYSTEM_PATH });
    assert.equal(odd.status, 1);
    assert.match(odd.stderr, /Add it to PATH yourself/u);
    assert.ok(existsSync(join(home, "$bin/endue")));
    assert.equal(activate(cli, ["--profile", "a", "b"], env).status, 2);
  });

  it("takes over another endue CLI's or a broken link, never another program's", () => {
    const home = scratch("endue-handover-");
    const bin = join(home, "bin");
    const env = { HOME: home, PATH: SYSTEM_PATH };
    const app = cliFolder(join(home, "endue.app/Contents/Resources/cli"));
    const standalone = cliFolder(join(home, "share/endue/cli/bin"));
    const released = readFileSync(ACTIVATE, "utf8").replace(
      /^# endue CLI:.*$/mu,
      "# Expose the two packaged commands in an explicitly chosen directory.",
    );
    const older = cliFolder(join(home, "older/cli"), released);
    const linked = (name) => realpathSync(join(bin, name));
    for (const cli of [app, standalone, older, app]) {
      const result = activate(cli, [bin], env);
      assert.equal(result.status, 0, result.stderr);
      for (const name of ["endue", "desk"]) assert.equal(linked(name), join(cli, name));
    }
    rmSync(join(home, "endue.app"), { recursive: true });
    assert.equal(activate(standalone, [bin], env).status, 0);
    assert.equal(linked("endue"), join(standalone, "endue"));

    const other = join(home, "other");
    mkdirSync(other);
    writeFileSync(join(other, "endue"), "#!/bin/sh\nexit 23\n", { mode: 0o755 });
    rmSync(join(bin, "endue"));
    symlinkSync(join(other, "endue"), join(bin, "endue"));
    assert.equal(activate(older, [bin], env).status, 1);
    assert.equal(realpathSync(join(bin, "endue")), join(other, "endue"));
    const shadowed = activate(older, [join(home, "bin2")], {
      ...env,
      PATH: `${other}:${SYSTEM_PATH}`,
    });
    assert.equal(shadowed.status, 1);
    assert.match(shadowed.stderr, /already resolves to/u);
  });
});

/** A release folder with the CLI archive of `version` and its SHA-256 list. */
function release(dir, version, { activator = readFileSync(ACTIVATE), sum } = {}) {
  const name = `endue-cli_${version}_linux-x86_64`;
  const root = join(dir, "build", name);
  mkdirSync(join(root, "bin"), { recursive: true });
  writeFileSync(join(root, "LICENSE"), "Apache-2.0\n");
  writeFileSync(join(root, "bin/endue"), `#!/bin/sh\necho "endue ${version}"\n`, { mode: 0o755 });
  symlinkSync("endue", join(root, "bin/desk"));
  writeFileSync(join(root, "bin/activate"), activator, { mode: 0o755 });
  const archive = join(dir, `${name}.tar.gz`);
  const tar = spawnSync("tar", ["-czf", archive, "-C", join(dir, "build"), name]);
  assert.equal(tar.status, 0, String(tar.stderr));
  rmSync(join(dir, "build"), { recursive: true });
  const digest = sum ?? createHash("sha256").update(readFileSync(archive)).digest("hex");
  writeFileSync(join(dir, "SHA256SUMS-cli"), `${digest}  ${name}.tar.gz\n`);
}

describe("install-cli.sh", unix, () => {
  const home = scratch("endue-cli-only-");
  const downloads = join(home, "downloads");
  const env = {
    HOME: home,
    SHELL: "/bin/sh",
    PATH: SYSTEM_PATH,
    ENDUE_CLI_TARGET: "linux-x86_64",
    ENDUE_CLI_DOWNLOADS: pathToFileURL(downloads).href,
  };
  const install = (...args) => spawnSync("/bin/sh", [INSTALL, ...args], { encoding: "utf8", env });
  const prefix = join(home, ".local/share/endue/cli");
  const endue = () =>
    spawnSync(join(home, ".local/bin/endue"), ["--version"], { encoding: "utf8" }).stdout.trim();

  it("installs a release's CLI, links it and names the folder in the startup file", () => {
    mkdirSync(downloads);
    release(downloads, "9.9.9");
    const result = install("--version", "9.9.9");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Installed endue 9\.9\.9/u);
    assert.equal(endue(), "endue 9.9.9");
    assert.equal(realpathSync(join(home, ".local/bin/desk")), join(prefix, "bin/endue"));
    assert.ok(readFileSync(join(home, ".profile"), "utf8").includes("$HOME/.local/bin"));
  });

  it("replaces its earlier copy in place, and only after the archive checks out", () => {
    rmSync(downloads, { recursive: true });
    mkdirSync(downloads);
    release(downloads, "9.9.10");
    assert.equal(install("--version", "v9.9.10", "--no-profile").status, 0);
    assert.equal(endue(), "endue 9.9.10");
    rmSync(downloads, { recursive: true });
    mkdirSync(downloads);
    release(downloads, "9.9.11", { sum: "0".repeat(64) });
    const tampered = install("--version", "9.9.11");
    assert.equal(tampered.status, 1);
    assert.match(tampered.stderr, /does not match its SHA-256/u);
    assert.equal(endue(), "endue 9.9.10");
  });

  it("refuses a release older than the installer and a folder that holds something else", () => {
    rmSync(downloads, { recursive: true });
    mkdirSync(downloads);
    release(downloads, "0.6.0", { activator: "#!/bin/sh\n# Expose the two packaged commands\n" });
    const older = install("--version", "0.6.0");
    assert.equal(older.status, 1);
    assert.match(older.stderr, /predates this installer/u);
    assert.equal(endue(), "endue 9.9.10");
    const elsewhere = join(home, "elsewhere");
    mkdirSync(elsewhere);
    copyFileSync(INSTALL, join(elsewhere, "kept"));
    const taken = install("--version", "0.6.0", "--prefix", elsewhere);
    assert.equal(taken.status, 1);
    assert.match(taken.stderr, /holds something other/u);
    assert.ok(existsSync(join(elsewhere, "kept")));
    assert.equal(install("--version").status, 2);
  });
});

describe("the smokes", () => {
  const SMOKES = ["e2e/smoke/install-and-launch.sh", "scripts/cef-package/upgrade-smoke.sh"];

  it("run the disk image's installer in the run's own home, never the caller's (#1041)", () => {
    for (const file of SMOKES) {
      const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
      const runs = lines.flatMap((line, at) =>
        /Install endue\.command" --/u.test(line) ? [at] : [],
      );
      assert.ok(runs.length > 0, `${file} installs from the disk image`);
      for (const at of runs) {
        // The command with the line it continues, when it does.
        const command = lines[at - 1].endsWith("\\") ? `${lines[at - 1]}\n${lines[at]}` : lines[at];
        assert.match(
          command,
          /^\s*(?:env [^\n]*HOME="\$home" \\\n|isolated )/u,
          `${file}:${at + 1} runs the installer with the caller's HOME`,
        );
      }
    }
    const smoke = readFileSync(join(ROOT, SMOKES[0]), "utf8");
    const made = smoke.indexOf('home="$(mktemp -d');
    assert.ok(
      made > 0 && made < smoke.indexOf("\n  install_package\n"),
      "the home is made before the install",
    );
    const upgrade = readFileSync(join(ROOT, SMOKES[1]), "utf8");
    assert.match(
      upgrade,
      /^isolated\(\) \{ env -i HOME="\$home" /mu,
      "isolated sets the run's home",
    );
  });
});
