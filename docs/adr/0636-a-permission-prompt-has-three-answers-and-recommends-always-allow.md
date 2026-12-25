---
status: superseded by 0917
date: 2026-12-12
decision-makers: Team endue
---

# A permission prompt has three answers and recommends Always allow

## Context and Problem Statement

A permission prompt offered four buttons of the same weight: Allow once, Allow this session, Always
allow and Don't allow. Only built-in apps saw Always allow first ([ADR 0370](0370-built-in-permission-cards-present-the-lasting-grant-first.md)).
People could not tell which buttons allow and which refuse, nor which answer is expected, and a
session grant brought the same question back at every start. Confirmation buttons should be few.

## Decision Drivers

- One look tells allowing from refusing, and which answer is recommended.
- Fewer questions: a request the person accepts should not come back.
- A broad request (CORE-03: a shell, the home folder, a whole disk, `perm:manage`…) is never nudged.
- Refusal stays the safe default for the keys.

## Considered Options

- Three answers, Always allow recommended for every caller unless the request is broad.
- Keep four answers and only mark one as recommended.
- Two answers (Allow, Don't allow), with Allow meaning always.

## Decision Outcome

Chosen option: three answers. The prompt shows Always allow, as the primary button with a
"Recommended" mark, then Allow once, then Don't allow, set apart at the far end of the row. For a
broad request nothing is recommended: Allow once comes first and Always allow is a plain button.
Don't allow keeps the initial focus and the arming delay (ADR 0335). Allow this session leaves the
card; the core's `session` duration stays in the contract, so callers and stored grants keep working.
The agent approval card (ADR 0078) is unchanged: it guards irreversible calls one at a time.

### Consequences

- Good: an accepted request is asked once; the card has one obvious choice.
- Good: Allow once still covers a one-off; Permissions lists and revokes a lasting grant.
- Bad: a person who wanted "until I quit" now chooses between once and always.

## More Information

- Supersedes [ADR 0370](0370-built-in-permission-cards-present-the-lasting-grant-first.md).
