---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# The person's agents open and close by a plain line, all of them, so many or by name

Builds on [ADR 0999](0999-at-the-desk-a-line-is-about-the-desks-own-windows.md) (the desk's own windows by a plain
line) and [ADR 0992](0992-a-line-that-asks-for-several-plain-things-is-done-with-no-model.md) (several things in one
line). Amends [ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md), where a line that opens something by its
name meant an app.

## Context and Problem Statement

"에이전트 다 열어 줘", "에이전트 3개 열고 바둑판으로 배열해 줘", "open the marketing agent": each agent on the bar has a window,
and a click opens it. Asked for in words it was a turn of Eris's brain: a call for the list of agents, a call for each
window, and an answer after each of some 4.4 seconds. ADR 0999 reads acts on windows that are there, and ADR 0984 opens
apps.

An agent is named by its owner, in any language, with tags, emoji and addresses in it, and often like an app, a site or
a thing: "Slack", "메모", "회의록". How does one open at once, by as much of its name as a person says, and never where
the app, the page or the document was meant?

## Decision Drivers

* As fast as the command itself, with nothing asked of a model
* A wrong window opened is a small harm, a wrong one closed or work handed to the wrong agent is not
* Said from anywhere: at the desk, over another app, from the phone
* Her brain opens ten agents with one call as well

## Considered Options

* Two commands of the desk's for all of them at once, the first of which names the agents in what it takes
* The core asks the desk for its agents with every line
* The agents come with each line, beside the windows in sight
* The decision model picks the agent from a list

## Decision Outcome

Chosen option: "two commands, the first of which names the agents". The core keeps what every command takes, so a line
costs no question to the desk, wherever it is said, and her brain needs no list first. To send them along with each line
would change the contract of `brain.say` for something that seldom changes. The decision model would have to be scored
anew, on names that it has never seen (ADR 0472).

* **The commands** (`packages/runtime/src/arrange/agents.ts`). `desk.windows.open-agents` opens every agent on the bar,
  the first `count` that are not open, or those named in `agents`, in one change of the desk and 24 at most a call. One
  that is open comes forward. It answers which opened, which were open and how many are left. Two agents of one name are
  named with their address besides. With more than 100 on the bar it names none, for the tools offered to her go out
  with each of her answers. `desk.windows.close-agents` closes the agents' windows of the desktop in front: their
  conversations are kept, so nobody is asked. Neither gives an agent work or a message.
* **All, or so many** (`everyday/*.txt`, `ours.json`) are acts like those of ADR 0999, in six languages and while the
  person is at the desk: over another app "all agents" may be that app's. She says how many opened, that all were open,
  or how many there still are. For that an act may name the list of its command's answer that is counted (`counts`). An
  answer without the list, or one where none opened though some are left, goes to the brain with what was done.
* **By name** (`core_quick_agents.rs`; what an agent may be called is `agents.rs` of desk-spoken). The less of the name
  is said, the more has to speak for an agent:

  | What the line says | What of the name may be missing | When the agent is meant |
  | --- | --- | --- |
  | The word for an agent: "마케팅 에이전트 열어 줘" | its signs, its tags in brackets, that word | always |
  | Its whole name, at the desk: "코덱스 열어 줘" | its signs | before an app of the computer's, but not where the desk has an app of that name, where an app named after a thing has it ("사진"), or where it is the name of a site |
  | Any other name | its signs and tags | where no app goes by it and no page is asked for |

  So "슬랙 열어 줘" opens Slack, though an agent is called "Slack": many are named after what they work with. "회의록 열어 줘"
  with an agent called "회의록 에이전트" is the brain's, for a document may be meant. So is a name that two agents have.
* **Only "open" opens one**, and what means no more than that ("띄워 줘", "bring up"). "켜 줘", "실행해 줘" and "start" may
  be about the agent itself, and are the brain's.
* **In a line of several things** what follows is done in the windows that opened. "배열해 줘", "tile them" with no word
  for a window tiles the desk's windows, by itself too. After the agents closed, nobody can tell which window is in use
  (ADR 0999).

### Consequences

* Good, because five agents are one change of the desk and one sentence, where they were a list and five calls.
* Good, because the names made ready for a line cost 7 to 9 ms for 100 agents, the most she is told of, and only a line
  that opens something needs them. The first Korean line reads its tables in 58 ms, as before.
* Bad, because at the desk an agent called as an app of the computer's is comes first: the app is "코덱스 앱 열어 줘".
* Bad, because the names go out with her tools, and whoever may run this command reads them. Her brain had them from
  `desk.endue.agents` already, and `desk.windows.list` gives the title of every window to whoever may run that.
* Neutral, because a name is found as it is written: "마케팅" is not "Marketing". The brain knows that it is.
* Neutral, because "에이전트 3개 닫아 줘" (which three?), "에이전트 3 열어 줘" (one called so?) and "에이전트 열어 줘" (the app of
  that name) are not read as these acts.

### Confirmation

`packages/runtime/src/arrange/agents.test.ts` (which open and in what order, two of one name, at most 24, one that is
open on another desktop, a name that is not there, names that change, what closes and what stays);
`crates/desk-spoken/src/agents.rs` (what an agent of each shape of a name goes by) and `src/everyday/agents.rs` (what is
said for all and for so many in six languages, and what is none); `crates/desk-intent/tests/ours.rs` (what is said of so
many); `crates/desk-core/tests/desk_line/agents.rs` (each of these from the line to the command, beside apps, sites and
things of the same name, at the desk and away from it, in a line of several things, with an answer that tells nothing).
