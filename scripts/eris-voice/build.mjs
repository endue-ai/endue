// Build the signed-in-bundle Mac helper from a content-verified source archive. No model is packaged.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { arch } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const revision = "ef339be58a778b062e1c14382347964552eae007";
const archiveHash = "0a413283be0b51b7c055d8fc3d4f4c2306e09142d0fed6425d06a6e3010d4b76";
const source = join(root, "scripts/eris-voice/speaker.m");
const hash = (data) => createHash("sha256").update(data).digest("hex");

export function buildVoice(destination, cpu = arch() === "arm64" ? "arm64" : "x86_64") {
  if (!["arm64", "x86_64"].includes(cpu)) throw Error("Unsupported macOS voice architecture");
  const cache = join(root, "target/eris-voice");
  mkdirSync(cache, { recursive: true });
  const key = hash(
    Buffer.concat([readFileSync(source), readFileSync(fileURLToPath(import.meta.url))]),
  );
  const entry = join(cache, cpu + "-" + key);
  if (!existsSync(entry)) {
    const temp = mkdtempSync(join(cache, "build-"));
    try {
      const tar = join(cache, revision + ".tar.gz");
      if (!existsSync(tar) || hash(readFileSync(tar)) !== archiveHash) {
        const part = join(temp, "source.tgz");
        execFileSync("/usr/bin/curl", [
          "-q",
          "-fLsS",
          "--retry",
          "3",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "https://codeload.github.com/gabriele-mastrapasqua/qwen3-tts/tar.gz/" + revision,
          "-o",
          part,
        ]);
        if (hash(readFileSync(part)) !== archiveHash)
          throw Error("Qwen engine source checksum mismatch");
        renameSync(part, tar);
      }
      execFileSync("/usr/bin/tar", ["-xzf", tar, "--strip-components=1", "-C", temp]);
      const flags = [
        "-mmacosx-version-min=13.0",
        "-arch",
        cpu,
        cpu === "arm64" ? "-mcpu=apple-m1" : "-march=x86-64",
      ];
      execFileSync(
        "/usr/bin/make",
        [
          "-s",
          "-j4",
          "blas",
          "EXTRA_CFLAGS=-UACCELERATE_NEW_LAPACK",
          "CC=clang " + flags.join(" "),
          "UNAME_M=" + cpu,
          "ARCH_FLAGS=" + flags.join(" "),
        ],
        { cwd: temp, env: { ...process.env, MACOSX_DEPLOYMENT_TARGET: "13.0" } },
      );
      const objects = readdirSync(temp).filter((name) => name.endsWith(".o") && name !== "main.o");
      const built = join(temp, "built");
      mkdirSync(built);
      execFileSync(
        "/usr/bin/xcrun",
        [
          "clang",
          ...flags,
          "-O2",
          "-fobjc-arc",
          "-Wl,-dead_strip",
          "-I.",
          "-Ithird_party/ingot/include",
          source,
          ...objects,
          "vendor/lz4.o",
          "third_party/ingot/libingot.a",
          "-framework",
          "Accelerate",
          "-framework",
          "AVFoundation",
          "-framework",
          "Foundation",
          "-o",
          join(built, "eris-voice"),
        ],
        { cwd: temp, env: { ...process.env, MACOSX_DEPLOYMENT_TARGET: "13.0" } },
      );
      const licenses = [
        "LICENSE",
        "third_party/ingot/LICENSE",
        "third_party/kleidiai/NOTICE.md",
        "third_party/kleidiai/Apache-2.0.txt",
      ].map((file) => readFileSync(join(temp, file), "utf8"));
      licenses.push(readFileSync(join(temp, "vendor/lz4.c"), "utf8").split("*/")[0] + "*/");
      writeFileSync(join(built, "eris-voice-licenses.txt"), licenses.join("\n\n"));
      try {
        renameSync(built, entry);
      } catch (err) {
        if (!existsSync(entry)) throw err;
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  mkdirSync(destination, { recursive: true });
  for (const file of ["eris-voice", "eris-voice-licenses.txt"])
    copyFileSync(join(entry, file), join(destination, file));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2])
    throw Error("Usage: node scripts/eris-voice/build.mjs <resources> [arm64|x86_64]");
  buildVoice(resolve(process.argv[2]), process.argv[3]);
}
