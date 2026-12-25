// Build Eris's hearing helper, `eris-hearing` (ADR 0492, ADR 0546): whisper.cpp's `whisper-cli`
// from a pinned release, for the Windows and Linux packages. git fetches the release's tag, checks
// every object's hash as it comes, and the commit must be the pinned one. CMake builds it static,
// without OpenMP, SDL2 or curl, for any x86-64 with AVX2, with the static Visual C++ runtime on
// Windows: one file that needs nothing beside it. No model is packaged; the person downloads it
// after a yes. The build is kept under target/eris-hearing and copied from there.
//   node scripts/eris-hearing/build.mjs <destination> [windows|linux]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The whisper.cpp release the helper is built from (MIT). */
export const WHISPER = {
  repository: "https://github.com/ggml-org/whisper.cpp",
  tag: "v1.9.6",
  commit: "96ec4d9823e9d0211944172da35f9f29134af990",
};

/** The helper's file, as desk-sys's recogniser looks for it beside the desk's executable. */
export const hearingName = (os) => (os === "windows" ? "eris-hearing.exe" : "eris-hearing");
/** The licences of what the helper is made of, beside it in the stage. */
export const LICENCES = "eris-hearing-licenses.txt";

/** CMake's configure arguments for `os`: whisper-cli, static and for any x86-64 with AVX2. */
export function cmakeConfigure(os, source, build) {
  if (os !== "windows" && os !== "linux") {
    throw new Error(`eris-hearing is built for Windows and Linux, not ${os}`);
  }
  return [
    "-S",
    source,
    "-B",
    build,
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    "-DWHISPER_BUILD_TESTS=OFF",
    "-DWHISPER_BUILD_SERVER=OFF",
    "-DWHISPER_BUILD_EXAMPLES=ON",
    "-DWHISPER_SDL2=OFF",
    "-DWHISPER_CURL=OFF",
    // -march=native fits the runner's processor only: ggml's AVX2, FMA and F16C build instead.
    "-DGGML_NATIVE=OFF",
    // OpenMP would need libgomp or vcomp140.dll beside the helper; ggml's own threads do.
    "-DGGML_OPENMP=OFF",
    "-DGGML_CCACHE=OFF",
    ...(os === "windows"
      ? ["-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded", "-DCMAKE_POLICY_DEFAULT_CMP0091=NEW"]
      : []),
  ];
}

/**
 * The helper's licences, from whisper.cpp's tree (`read` gives a file's text): whisper.cpp's and
 * ggml's MIT licence, and the licence at the end of each header whisper-cli compiles in.
 */
export function hearingLicences(read) {
  const last = (file) => {
    const text = read(file);
    return text.slice(text.lastIndexOf("/*")).trim();
  };
  const { repository, tag, commit } = WHISPER;
  return [
    `eris-hearing is whisper.cpp's whisper-cli, ${tag} (${commit}), ${repository}.`,
    `whisper.cpp and ggml (LICENSE):\n\n${read("LICENSE").trim()}`,
    `miniaudio (examples/miniaudio.h):\n\n${last("examples/miniaudio.h")}`,
    `stb_vorbis (examples/stb_vorbis.c):\n\n${last("examples/stb_vorbis.c")}`,
  ].join("\n\n");
}

/** Fetch the pinned release into `source`, and refuse any other commit. */
function fetchSource(source) {
  const git = (...args) =>
    execFileSync("git", ["-c", "core.autocrlf=false", "-c", "advice.detachedHead=false", ...args], {
      cwd: source,
      encoding: "utf8",
    }).trim();
  git("init", "-q");
  git("fetch", "-q", "--depth", "1", WHISPER.repository, `refs/tags/${WHISPER.tag}`);
  git("checkout", "-q", "FETCH_HEAD");
  const head = git("rev-parse", "HEAD");
  if (head !== WHISPER.commit) {
    throw new Error(`whisper.cpp ${WHISPER.tag} is ${head}, not the pinned ${WHISPER.commit}`);
  }
}

/** Build `eris-hearing` for `os` (`windows` or `linux`) into `destination`; its path. */
export function buildHearing(destination, os) {
  const name = hearingName(os);
  const cache = join(root, "target/eris-hearing");
  mkdirSync(cache, { recursive: true });
  const key = createHash("sha256")
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest("hex")
    .slice(0, 16);
  const entry = join(cache, `${os}-${key}`);
  if (!existsSync(join(entry, name))) {
    const temp = mkdtempSync(join(cache, "build-"));
    try {
      const source = join(temp, "source");
      const build = join(temp, "build");
      mkdirSync(source);
      fetchSource(source);
      execFileSync("cmake", cmakeConfigure(os, source, build), { stdio: "inherit" });
      execFileSync(
        "cmake",
        ["--build", build, "--config", "Release", "--target", "whisper-cli", "--parallel", "4"],
        { stdio: "inherit" },
      );
      const cli = os === "windows" ? "whisper-cli.exe" : "whisper-cli";
      const built = [join(build, "bin", cli), join(build, "bin", "Release", cli)].find(existsSync);
      if (!built) throw new Error(`whisper.cpp's build made no ${cli}`);
      const licences = hearingLicences((file) => readFileSync(join(source, file), "utf8"));
      if ((licences.match(/licen[cs]e|public domain/giu) ?? []).length < 4) {
        throw new Error(`whisper.cpp ${WHISPER.tag}'s licences moved: read them again`);
      }
      const out = join(temp, "out");
      mkdirSync(out);
      copyFileSync(built, join(out, name));
      if (os === "linux") execFileSync("strip", ["--strip-unneeded", join(out, name)]);
      writeFileSync(join(out, LICENCES), `${licences}\n`);
      try {
        renameSync(out, entry);
      } catch (err) {
        if (!existsSync(join(entry, name))) throw err;
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  mkdirSync(destination, { recursive: true });
  for (const file of [name, LICENCES]) copyFileSync(join(entry, file), join(destination, file));
  if (os !== "windows") chmodSync(join(destination, name), 0o755);
  return join(destination, name);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const os = process.argv[3] ?? (process.platform === "win32" ? "windows" : "linux");
  if (!process.argv[2]) {
    throw Error("Usage: node scripts/eris-hearing/build.mjs <destination> [windows|linux]");
  }
  console.log(buildHearing(resolve(process.argv[2]), os));
}
