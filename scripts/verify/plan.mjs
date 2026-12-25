// What a change is checked with (`just verify`). Pure: the paths that changed go in, the checks they
// need come out. A check is left out only where nothing it reads changed; in doubt it runs.

/** What neither the Rust tests nor the lints read. */
const NOT_RUST = [
  /^docs\/(?!(?:shell-locks|environment)\.md$)/,
  /^[^/]+\.md$/,
  /^(?:\.github|\.claude|\.codex|brand|spikes)\//,
  /^e2e\/(?!perf\/)/,
  /^packages\/runtime\/e2e\//,
  /^(?:packages|desktop|apps)\/.+\.test\.ts$/,
  /^scripts\/(?!cef-package|eval-eris\/|(?:(?:github-upgrade-path|eval-eris|test-rust|test-suites)\.mjs|release-apps\.json)$)/,
];

/**
 * What the desk's own program is built from (`just check-shell`), with the palette's page and
 * catalogs, which it embeds and its test reads file by file (palette_assets.rs).
 */
const SHELL = [
  /^desktop\/desk\/shell\//,
  /^apps\/palette\/(?:ui|messages)\/(?!.+\.test\.ts$)/,
  /^crates\/(?!desk-(?:cli|mcp)\/)[^/]+\/(?:src\/|build\.rs|Cargo\.toml)/,
  /^(?:Cargo\.(?:toml|lock)|rust-toolchain\.toml|clippy\.toml)$/,
];

/** What no TypeScript test reads. */
const NOT_VITEST = [
  /^docs\/(?:adr|i18n|qa|security)\//,
  /^[^/]+\.md$/,
  /^(?:\.claude|\.codex|fuzz|spikes)\//,
  /^crates\/[^/]+\/(?:tests|benches)\//,
  /^packages\/runtime\/e2e\/(?!fixture\/)/,
];

/** What the pages of the runtime e2e are made of, or served and driven by, beside the specs. */
const PAGES = [
  /^packages\/(?:app-sdk|bridge|runtime|ui)\/(?!.+\.(?:test|spec)\.ts$)(?!README\.md$)/,
  /^(?:apps|desktop\/desk\/src)\/(?!.+\.test\.ts$)/,
  /^(?:examples|e2e\/fixtures|market|specs)\//,
  /^docs\/design\//,
  /^crates\/desk-(?:bridge|wm|wm-wasm)\/(?:src\/|Cargo\.toml)/,
  /^crates\/desk-web\/src\/app-csp\.txt$/,
  /^scripts\/(?:e2e\.mjs|e2e\/|desk-wm-wasm\.mjs)/,
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[\w.]*\.json)$/,
];
const SPEC = /^packages\/runtime\/(e2e\/[\w-]+\.spec\.ts)$/;

/** What only the desk itself shows; its e2e needs it built first. */
const APP = [
  /^desktop\/desk\//,
  /^crates\/desk-(?:boot|compositor|core|surface|sys|web|wm)\/src\//,
  /^e2e\/(?!perf\/|README\.md$)/,
  /^apps\/(?!.+\.test\.ts$)/,
];

/** What draws, moves or sizes windows (AGENTS.md, Boundaries). */
const MOTION = [
  /^crates\/desk-(?:compositor|wm)\/src\//,
  /^desktop\/desk\/shell\/src\/(?:compositor_window|web_host)/,
];

const some = (rules, file) => rules.some((rule) => rule.test(file));

export const readByRust = (file) => !some(NOT_RUST, file);
export const readByVitest = (file) => !some(NOT_VITEST, file);
export const readByPages = (file) => some(PAGES, file);

/** The runtime e2e a change needs: "all", or the specs it changed when it changed nothing they open. */
const pagesFor = (files) =>
  files.some(readByPages) ? "all" : files.flatMap((file) => SPEC.exec(file)?.[1] ?? []);

/** Code that one system compiles and another does not. */
const OF_A_SYSTEM = /\bcfg\(.*\b(?:target_os|windows|unix)\b/;

/**
 * The checks a change to `files` needs; the static ones, which take seconds, always run.
 * @param {string[]} files
 * @param {(file: string) => string} [read] what a file holds now, "" for one that is gone
 */
export function plan(files, read = () => "") {
  const needs = (rules) => files.some((file) => some(rules, file));
  const byHand = [];
  if (needs(APP)) byHand.push("just build-shell && DESK_COMPOSITOR_HEADLESS=1 just test-app-e2e");
  if (needs(MOTION)) byHand.push("just perf-motion");
  return {
    rust: files.some(readByRust),
    shell: needs(SHELL),
    // What this computer leaves out of its own build, nothing else here compiles.
    systems: files.some((file) => file.endsWith(".rs") && OF_A_SYSTEM.test(read(file))),
    vitest: files.some(readByVitest),
    pages: pagesFor(files),
    byHand,
  };
}
