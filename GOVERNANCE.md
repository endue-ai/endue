# Governance

## Today

endue has a single maintainer, Team endue. The maintainer decides what changes and what is released, and owns
the protected areas of the repository (`.github/workflows/`, `specs/`, `brand/`). endue is developed in the
team's own repository, and each release arrives in `endue-ai/endue` as one commit with its source (ADR 1003).

## How decisions are made

- What to change is decided on issues, the ones opened in `endue-ai/endue` among them (`CONTRIBUTING.md`).
- Decisions that are hard to reverse are written as ADRs in `docs/adr/`, so the reasoning is public with the
  release it belongs to. An issue can challenge one, and a new ADR replaces it.
- The design source of truth is `docs/ko/desk-structure.md`. When code and the design disagree, an ADR
  records the decision and the design document is updated.

## Changing this

An ADR adds a maintainer or opens the repository to pull requests, and updates this file, `CONTRIBUTING.md` and
`.github/CODEOWNERS` with it.

## Contact

team@endue.ai
