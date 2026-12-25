#!/usr/bin/env node
// What a GitHub Release a person published carries (release-macos.yml, ADR 0229): the macOS desk's
// disk image for Apple silicon (ADR 0402) under its canonical name (scripts/release-collect.mjs),
// and a macOS section in the release's notes that links it and says whether Apple knows the build.
//   node scripts/release-assets.mjs version v0.1.0                    prints 0.1.0, or fails (in
//     GitHub Actions also when the release leaves official apps out while nobody could read them)
//   node scripts/release-assets.mjs files dist --version 0.1.0        prints the files to attach
//   node scripts/release-assets.mjs notes body.md --repo owner/name --tag v0.1.0 --version 0.1.0
//     --signed true|false                                             prints the notes with the section
// --cli adds the Linux CLI's downloads; --installer also the CLI-only installer (ADR 0446).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { guardRelease } from "./release-reach.mjs";
import { compare, parse } from "./release-version.mjs";

export const MAC_TARGETS = [{ target: "darwin-aarch64", label: "Apple silicon" }];
export const SUMS = "SHA256SUMS-macos";
const START = "<!-- release-macos:start -->";
const END = "<!-- release-macos:end -->";

/** The version a release tag names: `v0.1.0` or `v0.1.0-beta.2`, nothing else. */
export function tagVersion(tag) {
  const text = String(tag);
  const version = text.slice(1);
  if (!text.startsWith("v") || version.includes("+") || !parse(version) || /^v/u.test(version)) {
    throw new Error(`${text} is not a release tag (vX.Y.Z or vX.Y.Z-<pre>)`);
  }
  return version;
}

/** The first branded line, including its prereleases. Published 0.3 artifacts keep their URLs. */
function branded(version) {
  return compare(tagVersion(`v${version}`), "0.4.0-0") >= 0;
}

export function desktopPrefix(version) {
  return `${branded(version) ? "endue" : "endue-desk"}_${version}_`;
}

/** The disk images of `version`, one per macOS target. */
export function macImages(version) {
  return MAC_TARGETS.map(({ target }) => `${desktopPrefix(version)}${target}.dmg`);
}

export function cliFiles(version) {
  const archive = `endue-cli_${version}_linux-x86_64.tar.gz`;
  return [archive, `${archive}.sig`, "SHA256SUMS-cli"];
}

/** The CLI-only installer a release carries, its version written in (ADR 0446). */
export const CLI_INSTALLER = "install-cli.sh";

/** Downloadable CLI files and their verification data at the same tag as the app. */
export function cliSection({ repo, tag, version, installer = false }) {
  const [archive, signature, sums] = cliFiles(version);
  const url = (name) => `https://github.com/${repo}/releases/download/${tag}/${name}`;
  return [
    "## endue CLI for Linux x86_64",
    "",
    ...(installer
      ? [
          "Install only the CLI, checked against its SHA-256 and linked into `~/.local/bin`:",
          "",
          "```sh",
          `curl -fsSL ${url(CLI_INSTALLER)} | sh`,
          "```",
          "",
        ]
      : []),
    `[${archive}](${url(archive)}) · [SHA-256](${url(sums)}) · [versioned signature](${url(signature)})`,
    "",
    "Verify the publisher with `gh attestation verify <archive> --repo endue-ai/endue`.",
    "Extract the verified archive and run `bin/endue` directly. Set `ENDUE_BRAIN_URL` and pass one quoted prompt to `endue run`.",
  ].join("\n");
}

/** The files in `dist` to attach: the disk image and its checksums; a missing one fails. */
export function macFiles(dist, version, exists = existsSync, cli = false, installer = false) {
  const names = [
    ...macImages(version),
    SUMS,
    ...(cli ? cliFiles(version) : []),
    ...(cli && installer ? [CLI_INSTALLER] : []),
  ];
  const missing = names.filter((name) => !exists(join(dist, name)));
  if (missing.length > 0) throw new Error(`${dist} lacks ${missing.join(", ")}`);
  return names;
}

/** The notes' macOS section. */
export function macSection({ repo, tag, version, signed, cli = false, installer = false }) {
  const url = (name) => `https://github.com/${repo}/releases/download/${tag}/${name}`;
  const images = macImages(version);
  const endue = cli || branded(version);
  const lines = [
    START,
    endue ? "## endue app for macOS" : "## macOS",
    "",
    ...MAC_TARGETS.map(({ label }, at) => `- ${label}: [${images[at]}](${url(images[at])})`),
    "",
    `Checksums: [${SUMS}](${url(SUMS)}).`,
    "",
    signed
      ? "Signed with a Developer ID and notarised by Apple."
      : [
          "This build is not signed with a Developer ID and not notarised, so macOS refuses to open it",
          "the first time. Open it once, then allow it in System Settings > Privacy & Security > Open",
          endue
            ? "Anyway."
            : 'Anyway, or run `xattr -dr com.apple.quarantine "/Applications/endue Desk.app"`.',
        ].join(" "),
    ...(cli ? ["", cliSection({ repo, tag, version, installer })] : []),
    END,
  ];
  return lines.join("\n");
}

/** `body` with the macOS section at its end, in place of the one an earlier run wrote. */
export function withMacSection(body, section) {
  let rest = String(body ?? "");
  const from = rest.indexOf(START);
  const to = rest.indexOf(END);
  if (from >= 0 && to > from) rest = rest.slice(0, from) + rest.slice(to + END.length);
  rest = rest.trim();
  return `${rest ? `${rest}\n\n` : ""}${section}\n`;
}

async function main(args) {
  const value = (name) => {
    const at = args.indexOf(name);
    if (at < 0 || args[at + 1] === undefined) throw new Error(`${name} is missing`);
    return args[at + 1];
  };
  const [command, subject] = args;
  if (subject === undefined) throw new Error("usage: release-assets.mjs version|files|notes <arg>");
  if (command === "version") {
    const version = tagVersion(subject);
    // A tag's files are where a new desk reads its official apps from (#2031).
    await guardRelease();
    console.log(version);
  } else if (command === "desktop-prefix") {
    console.log(desktopPrefix(subject));
  } else if (command === "files") {
    const cli = args.includes("--cli");
    const installer = args.includes("--installer");
    for (const name of macFiles(subject, value("--version"), existsSync, cli, installer))
      console.log(join(subject, name));
  } else if (command === "cli-section") {
    const version = tagVersion(`v${subject}`);
    console.log(cliSection({ repo: value("--repo"), tag: `v${version}`, version }));
  } else if (command === "notes") {
    const signed = value("--signed");
    if (signed !== "true" && signed !== "false") throw new Error("--signed takes true or false");
    const tag = value("--tag");
    const version = value("--version");
    if (tagVersion(tag) !== version) throw new Error(`${tag} is not version ${version}`);
    const section = macSection({
      repo: value("--repo"),
      tag,
      version,
      signed: signed === "true",
      cli: args.includes("--cli"),
      installer: args.includes("--installer"),
    });
    process.stdout.write(withMacSection(readFileSync(subject, "utf8"), section));
  } else {
    throw new Error(`unknown command ${command}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`release-assets: ${error.message}`);
    process.exit(1);
  }
}
