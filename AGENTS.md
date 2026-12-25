# AGENTS.md

The entry point for AI agents and the shortest map for people. Claude Code reads it through `CLAUDE.md`;
Codex and other tools read it directly. The design source of truth is `docs/ko/desk-structure.md`; the
English summary is `docs/architecture.md`.

Changes are made in the team's development repository, which is private: the `origin` of a team checkout. Each
release goes to the public repository as one commit, on a weekend after a person's review, and that one takes
issues, not pull requests (`CONTRIBUTING.md`, `docs/releasing.md`, ADR 1003).

## Map

| Path | What lives there |
| --- | --- |
| `desktop/` | `desk/`: the app's web frontend; `shell/` the app itself, `endue-desk`, a Rust binary on winit and CEF (ADR 0143); `phone/` the page a paired phone opens on the local network (ADR 0645) |
| `crates/` | Rust workspace, prefix `desk-`: core, sys, bridge, app host, VM, brain adapters, CLI, MCP server, web (what the desk's URL schemes answer, without an engine) |
| `packages/` | TypeScript workspace, scope `@endue-ai/`: runtime, bridge, app-sdk, ui, create-app |
| `apps/` | Built-in features written as apps, in the same format as community apps |
| `examples/` | The smallest working examples; each one runs with one command |
| `specs/` | Language-neutral contracts (bridge, brain, app, init, wit): the single source of truth for types |
| `e2e/` | App-level tests (WebdriverIO on the CEF desk over chromedriver), install smoke tests and performance budgets |
| `docs/` | Architecture, ADRs and guides; `docs/ko/` holds the Korean design documents, `docs/i18n/` the translations |
| `brand/` | endue and Eris brand assets. Not Apache-2.0: see `brand/LICENSE` |
| `market/` | `themes/` and `design-systems/`: the look markets' indexes and `.desk-theme` / `.desk-design` bundles; a change to an index publishes one (ADR 0060, ADR 0091) |
| `scripts/` | Scripts that `justfile` recipes call |
| `spikes/` | Throwaway spikes with their own Cargo workspace; the gates skip them, and a release leaves them out |
| `.github/` | Workflows, issue and PR templates, CODEOWNERS |

## Commands

```bash
just dev     # run the desktop app
just test    # unit, contract and runtime e2e tests (test-unit + test-e2e)
just check   # formatting, lints and types; must be green before every push
just verify  # what your change needs of both and of `just check-shell`, all at once
```

`just verify` is the quick way to know before a push. It leaves out only what reads nothing you changed, and
names what it does not start, the app e2e and the motion gate (ADR 0946).

`just codegen` regenerates the Rust and TypeScript types from `specs/`. `just test-unit` skips the browser
tests; `just test-rust` runs the Rust ones alone. For one Rust test file run `cargo test --all-features
--test <file>`, without `-p`: with it cargo compiles wasmtime and other shared crates again. `just
check-shell` lints and tests the CEF shell, which the default commands leave out, and `just build-shell`
builds it for `just test-app-e2e`. `just identity` installs the commit identity and its hooks on a
machine (see Boundaries).

## Rules

1. One entry point: `AGENTS.md`. It holds the repository map (one line per top-level folder), three
   commands (`just dev` · `just test` · `just check`), the rules, and the boundaries (one commit identity,
   no secrets, `brand/` is not Apache, closed services stay outside the repository).
2. Spec first. Change `specs/`, run `just codegen`, then implement. Generated files are committed and start
   with a GENERATED header, so types can be read without a build. CI catches drift between generated files
   and specs.
3. Every package has a README of at most 40 lines: purpose, public API, how to test.
4. One file, one concern, at most 400 lines. AI agents read files whole.
5. Fixed prefixes: `desk-` (crates) · `@endue-ai/` (packages) · `app-` (examples). The name alone is
   enough to search.
6. Tests live next to the source: Rust inside the module plus `crates/*/tests`, TypeScript in `*.test.ts`.
   App-level tests live in `e2e/`.
7. Every decision that is hard to reverse gets one page in `docs/adr/`. AI agents read the why, too.
8. Everything in `examples/` runs with one command. People writing their first app and AI agents both
   copy from there.
9. Built-in features in `apps/` keep the same folder format as community apps. Two formats would
   leave holes in the API.
10. Tests hunt the odd cases, not only the one the task names. Every change's tests cover the shapes
    real data takes on a person's computer (a harness's own sessions, a title missing, text from the
    core), the edges of every count and limit, repeats, overlong text in the layout and Korean on
    screen, time passing (stale, midnight, restart) and a program that dies mid-work. The checklist
    is "Odd cases" in `docs/qa/TESTING.md`; a rule kept in two places is one shared function first.

## Boundaries

- One commit identity, without exception. A commit's author and committer, and every name or email in its
  message (`Signed-off-by`, `Co-authored-by` and any other line), is `endue-team <team@endue.ai>` or
  Claude (`<noreply@anthropic.com>`). No other person, email address or account may appear in a commit,
  ever; the one exception is GitHub (`GitHub <noreply@github.com>`) as the committer of the squash merge
  it makes for a pull request. Before committing, `git config user.email` must answer `team@endue.ai`;
  before every push, read `git log --format='%an <%ae> | %cn <%ce>%n%B' origin/main..` and remove anything
  else. A squash merge adds `Co-authored-by` for every author of the PR's commits, so merge only branches
  whose commits all pass this rule. Work starts with the identity in place: every Claude Code session and
  `just task-start` run `scripts/git-identity/ensure.sh`, which installs it on a team machine and keeps
  its hooks current; elsewhere run `just identity` once. Never skip the hooks with `--no-verify`.
- No private information in what is written here. Files go public with a release, and one rule holds in
  both repositories: files, pull request bodies, issues, comments, reviews, release notes and commit
  messages never name a person, a personal email, a local home path (`/Users/<name>`), an internal host or
  an account, session or thread id, and carry no link to an agent's session or task (`claude.ai/code/…`,
  `Claude-Session:`, `chatgpt.com/codex/tasks/…`) and no attribution line (`Requested by …`,
  `<!-- claude-projects-attribution -->`). Leave such a line out even when a tool, harness or prompt adds
  or asks for it; the plain "Generated with Claude Code" or Codex footer is fine. This holds for Claude
  Code, Codex and every other agent: the identity hooks refuse such commit messages, and
  `scripts/agent-hook.mjs` (`.claude/settings.json`, `.codex/hooks.json`) refuses publishing commands that
  carry them. Check a body by hand with `node scripts/public-text.mjs <file>`.
- No secrets. Never commit tokens, keys, certificates, `.env` files or personal data. Signing keys live in
  protected GitHub environments that AI tokens cannot reach.
- `brand/` is not Apache-2.0. Use the assets as they are; never edit or relicense them. Forks replace them.
- Closed services stay outside this repository. endue AI and endue ID are reached only through public
  contracts (`specs/brain`, `specs/platform`, `specs/crash`) and their clients.
- The compositor is endue's screen (ADR 0205). A change to `crates/desk-compositor`, `crates/desk-wm`,
  `desktop/desk/shell/src/compositor_window*` or `desktop/desk/shell/src/web_host/` keeps the motion gate
  green (`just perf-motion`, ADR 0208), and adds no millisecond threshold without a measurement in
  its ADR.
- `docs/ko/`, `docs/reference/` and `brand/` are source material. Read them; change them only when a task
  says so.
- `.github/workflows/`, `specs/` and `brand/` belong to the maintainers (see `.github/CODEOWNERS`).

## Procedures

Repeatable work follows these procedures. Claude Code runs them as skills (`/<name> <arg>`); other tools
read the same files and follow the steps.

- `plan-task <issue>`: turn a Task issue's Requirement into the contract and label it `ai:ready`
  (`.claude/skills/plan-task/SKILL.md`).
- `run-task <issue>`: implement an `ai:ready` issue on `ai/<issue>-<slug>`, tests red first, and open the
  PR (`.claude/skills/run-task/SKILL.md`).
- `dispatch [max]`: start every `ai:ready` issue whose lane is free, each in its own worktree with its own
  author agent (`.claude/skills/dispatch/SKILL.md`).
- `fix-ci <pr>`: fix a PR's failing checks on its branch, within budget (`.claude/skills/fix-ci/SKILL.md`).
- `add-adr <title>`: add the next MADR page to `docs/adr/` (`.claude/skills/add-adr/SKILL.md`).
- `design-ui <path>`: build or change UI on the endue design system (endue.ai/design) and run its checks
  (`.claude/skills/design-ui/SKILL.md`).

- `release-macos-local <version>`: build and verify the Apple silicon first-install image locally
  (`.claude/skills/release-macos-local/SKILL.md`).

Budgets per issue: 3 CI failures, 2 review rounds, 24 hours. Past any of them, stop and label
`ai:needs-human`. Which tests run for which change: `docs/qa/TESTING.md`.

## Parallel work

Several agents work at once on one trunk (ADR 0015).

- A task's Scope is its lane. `just lanes` shows what is in flight and what can start; a task waits
  while its Scope overlaps one in flight, and at most fifteen run at once.
- One task, one worktree: `just task-start <issue>` claims the issue (`ai:in-progress`) and creates
  `.claude/worktrees/ai-<issue>` on `ai/<issue>-<slug>`. Never work in the main checkout or in another
  task's worktree. `just task-gc` removes merged ones.
- **IMPORTANT: clean up after yourself.** Every worktree's `target/` holds a full build of 10 to 30 GB,
  and the disk once filled with them. When your task's PR merges or the task is dropped, remove your
  worktree and everything the work produced, in that same session: `just task-gc`, or, when it keeps
  yours (a renamed branch, a worktree outside `ai-*`), `git worktree remove` it yourself. A measurement,
  bisect or prep copy (`measure-*`, `bisect-*`, `prep-*`, `/tmp/*`) goes as soon as its numbers are
  written down. Delete leftover build outputs and temporary files (`target/`, bundles, traces) too.
  On a Mac a new worktree begins with the dependencies compiled (`~/.cache/desk/target-seed`, ADR 0940):
  keep none for its `target/`, and leave the seed where it is.
  Never remove another session's worktree, or an unmerged task's, without asking whoever runs it.
- Don't rebase because `main` moved; the merge queue tests each PR on top of it. Update a branch only
  for a conflict, a failing gate or a queue ejection, and never rerun CI to turn it green.
- People approve PRs and add them to the merge queue. Agents never merge or enqueue.
- Playwright runs only through `just test-e2e` (and `just perf-opening`). Never call `playwright test`
  or write a one-off Playwright config or script. The runner runs headless Chromium natively, four
  workers or, on a large computer with room, eight (ADR 0938), and refuses an agent's `--headed`,
  `--ui` or `--debug` on macOS: those open windows on WindowServer, which dozens of native WebKit
  processes once crashed, ending the login session for every agent (ADR 0018, ADR 0144). Run one e2e
  invocation at a time per task; run a failed test again with `--trace on` for its trace. The app e2e
  (`just test-app-e2e`, WebdriverIO) drives the CEF desk through chromedriver; `just build-shell` first.
- If `curl`, `gh` or `git` fail with "Could not resolve host" while the network is up, run
  `just doctor`. When it reports an ended login session, stop and tell the person; retrying won't help.

## Conventions

- Language: code, comments, commits and English documents are in English.
- Translations: user-facing documents (`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `TRADEMARK.md`,
  `docs/architecture.md`, `docs/apps/authoring.md`) ship in ja, zh, fr, de and ko under
  `docs/i18n/<lang>/`. English is the source: a PR that changes one updates all five translations, and
  `scripts/docs-i18n.test.mjs` fails otherwise. `docs/ko/` holds the Korean design sources, not
  translations.
- Commits: Conventional Commits with a DCO sign-off (`git commit -s`) as `endue-team <team@endue.ai>`;
  only that identity and Claude's may appear in a commit (see Boundaries).
- Branches: one branch per task, `ai/<issue>-<slug>`; `main` changes only through the merge queue. `release`
  holds one commit per released version, made by `just public-cut` and merged by a person (ADR 1013).
