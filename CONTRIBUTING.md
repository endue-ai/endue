# Contributing to endue

English · [日本語](docs/i18n/ja/CONTRIBUTING.md) · [中文](docs/i18n/zh/CONTRIBUTING.md) ·
[Français](docs/i18n/fr/CONTRIBUTING.md) · [Deutsch](docs/i18n/de/CONTRIBUTING.md) ·
[한국어](docs/i18n/ko/CONTRIBUTING.md)

Thank you for helping. `endue-ai/endue` holds the source of every released version. The team develops endue in
a repository of its own, and each release arrives here as one commit (ADR 1003). A change merged here would
be gone with the next release, so this repository takes issues, not pull requests.

## What helps

- **A bug**: open an issue with the "Bug report" form. The shortest steps that show it help most.
- **A wish**: open an issue with the "Feature request" form and say what you want to do.
- **A fix you found**: say in the issue where the fault is and what you would change. The team writes the
  change, and it arrives with a release.
- **A theme, a design system or a view for the market**: open an issue and attach its bundle. The steps are in
  `market/themes/README.md` and the folders beside it.
- **A question or an app to show**: GitHub Discussions.
- **A security weakness**: never in an issue. `SECURITY.md` says how to report it privately.

## Building it yourself

Start with `AGENTS.md`: it has the repository map, the commands and the rules that people and AI agents share.
All work goes through `just`, the same entry point CI uses:

```bash
just dev       # run the desktop app
just test      # unit tests (Rust and TypeScript)
just check     # formatting, lints and types
just codegen   # regenerate types from specs/
```

You may change endue and share your version under Apache-2.0, with a name and a look of its own: see
`TRADEMARK.md`.

## Licence

Text, code or a bundle you send for endue is licensed under Apache-2.0, as section 5 of the licence says, or, for
a bundle, under the licence it names. Files in `brand/` are not open for contributions; see `TRADEMARK.md`.
