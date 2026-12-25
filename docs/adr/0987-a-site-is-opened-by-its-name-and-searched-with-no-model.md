---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A site is opened by its name, and searched, with no model

Builds on [ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md) (an app opens by its name),
[ADR 0985](0985-a-small-act-asked-for-in-everyday-words-runs-with-no-model.md) (the ways to ask are written down) and
[ADR 0986](0986-a-web-page-is-handed-to-the-browser-with-nothing-pressed-or-typed.md) (a page is one act).

## Context and Problem Statement

"유튜브 열어 줘", "크롬에서 네이버 들어가 줘", "구글에서 서울 날씨 검색해 줘" are what people say first to something that
works their computer. Since ADR 0986 the act itself is one call to the system, and yet each of these lines went to
Eris's brain: some 4.4 seconds for the answer that opens the page and as much for the one that says so. All the
brain added was an address that hardly anyone would have to look up.

Where does the desk get the address from, which browser does it open in, and what does it leave to the brain?

## Decision Drivers

* Nothing is asked of a model, and nothing leaves the computer but the page that is opened
* A wrong page is worse than a slow one, and a wrong bank the worst
* A name may be an app's, a site's or a plain word: "디스코드", "네이버", "다음"
* Someone who speaks the language can read what is understood, and add to it

## Considered Options

* A list of sites by the names people give them, and the ways to ask written down whole
* The first result of a search for whatever name was said
* The decision model reads the line
* The person's bookmarks and history

## Decision Outcome

Chosen option: "a list of sites, and the ways to ask". The first result of a search sends every such line to a
search engine and may lead anywhere. The decision model picks from what it is given and writes no address, so it
would need the list too. Bookmarks are the person's own, and another permission for each browser.

* **The sites** (`desk_spoken`, `sites/known.txt`) are 157, each with its address, its names in the desk's six
  languages and, for 73, the address that finds words on it. Spaces and case do not matter. A name that is also a
  plain word is not there ("다음" is the next one), and no bank is. An address may be said too: "korail.com", with an
  ending that no file has unless the line goes to it ("suno.ai 들어가 줘", and not "suno.ai 열어 줘").
* **What is read** (`desk_spoken::visit`, `visits/ko.txt` and its neighbours) is a line that fits from end to end: to
  open or go to a site, to search it, "google" and "구글링해 줘", or to search with a browser, each with the browser
  and a new tab said wherever the language puts them. The words searched for stay as they were said, up to 80
  characters. Words that ask for more than a search of themselves are the brain's: "아이유 말고 아이브", "그 노래",
  "낮은 가격순으로", "… and tell me what you find".
* **An app comes before its page.** Where the line does not say that a page is meant, an app that goes by any of the
  site's names opens, so "디스코드" finds the app the system calls "Discord". Two of that name are the brain's, and so
  is a name on a computer that cannot say what is installed.
* **Where it opens** (`core_page.rs`): in the browser that the line names, running or not; else in the one in front;
  while the person is at the desk in the desk's own Browser, as a link there does, unless a new tab is asked for,
  which it has none of; else in the computer's default one. A system that hands no page over has the desk's own.
* **A search with a browser** goes where that browser searches by itself: Bing for Edge, Naver for Whale, else
  Google. With no site, no browser and no tab in it ("맛집 검색해 줘") it is the brain's, which may answer it.
* **It is the person's own act**, as opening an app by its name is: they said what and where. What is pointed at
  ("유튜브에서 이거 검색해 줘") the brain has to see first.
* **`endue.browser.go` takes `wait`**: with `false` it answers at once. The desk shows the person a page and reads
  none of it, so there is nothing to wait for.

### Consequences

* Good, because such a line costs the page alone, beside any brain and with none signed in.
* Good, because a line that names no site and no address costs less than a tenth of a millisecond, and no app is
  listed for it.
* Bad, because the list is kept by hand: a site that moves takes a line to mend, and one that is missing takes the
  old time.
* Bad, because a site already open in a tab opens again in another one.
* Bad, because the brain's session does not know of these pages in the next turn, as of every quick line.
* Neutral, because "보여 줘", "틀어 줘" and "찾아 줘" stay the brain's: they ask for what is on the page.

### Confirmation

`crates/desk-spoken/src/sites.rs` (every address can be opened, a name is one site's in a language), `address.rs`
(what is an address, and what only looks like one), `src/visits/tests.rs` (lines as people put them in six
languages) and `src/visits/odd.rs` (what is none, what is searched for, a long text, when the browsers are listed),
`crates/desk-core/tests/page_line.rs` (which browser, an app of the name, what is said, what is the brain's, a
system that hands no page over), `apps/browser/tests/agent.test.ts` (an answer at once).
