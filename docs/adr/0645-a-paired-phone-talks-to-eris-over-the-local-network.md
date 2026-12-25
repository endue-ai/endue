---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A paired phone talks to Eris over the local network

## Context and Problem Statement

Away from the desk (on the sofa, in the kitchen) the person cannot ask Eris anything, see what
waits on them, or stop a turn that went wrong. endue AI will carry this later, over the internet;
until then the data stays on the computer (#1289). How does a phone on the same network reach
Eris without an app, an account or a certificate, and without the desk opening a door that anyone
on that network can walk through?

## Decision Drivers

* Off until the person turns it on; nothing listens before that
* No app to install and no account: the phone's browser, paired once by its camera
* Only a phone the person paired can say anything, and only on the local network
* What the phone says is the person's own line, and every request is in the permission log
* The phone answers Eris's questions in words, as the desk does (#1288): no buttons that approve
* No certificate warning, which teaches people to click through warnings

## Considered Options

* HTTPS with a certificate the desk makes for itself
* A relay through endue AI
* Plain HTTP on the local network, each request and answer sealed with a key from the QR code

## Decision Outcome

Chosen option: "plain HTTP, sealed with a key from the QR code", because a self-made certificate
puts a warning in front of every phone and a relay needs endue AI and an account, which come later.

* A new crate, `desk-phone`, serves one page and a small API from the desk's process, on port
  47321 (another free port when that one is taken). The core only holds a `PhoneHost` (as the MCP
  reader, ADR 0566) and answers `phone.status`, `phone.setEnabled`, `phone.pair` and
  `phone.unpair` to the runtime alone; Settings › Phone is the one place that calls them.
* Pairing: **Pair** makes a phone id and a 32-byte key and shows them as a QR code of
  `http://<local address>:<port>/#<id>.<key>`. A browser never sends a fragment, so the key never
  crosses the network; the page takes it out of the address bar. A code pairs one phone within 5
  minutes; at most 8 phones are paired. `phone.json` in the data folder (mode 0600) holds the
  switch, the port and the phones.
* The code's key only pairs, once: a code stands on a screen, where someone may take a picture of it,
  and a browser may keep its address. In that one sealed request the page hands over a key it made
  for itself, and speaks with it from then on. It keeps that key before it sends it, so an answer
  lost on the way still leaves the phone paired. (At first the phone kept the code's key; a phone
  paired then goes on with it until it is paired again.)
* Sealing: every request and answer is ChaCha20-Poly1305 with the phone's key, bound to the phone, the
  path and the direction; the page's events too. A request carries its time and is refused outside
  ±2 minutes of the desk's clock (the page is told the desk's time and tries once more) or when
  its nonce was seen. A peer outside the private, link-local or loopback ranges, or a Host header
  that is not an address, `localhost` or a `.local` name (DNS rebinding), is refused before
  anything is read. Web Crypto is not offered on a page
  that is not a secure context, so the page carries a small cipher of its own, checked against RFC
  8439 and against the desk's on the same vectors.
* The phone speaks as the person: the server calls the core as the runtime (`desk`) for
  `brain.say`, `brain.stop`, `perm.pending` and `routines.list`, so a line from the phone is the
  person's, as one typed in the desk's talk line. Every request a phone sealed, served or refused, is
  one entry of the permission log with the caller `phone:<id>`. What anyone else sends is told too
  (`phone` when no paired phone is named), its path short and in plain characters, but at most 60
  times an hour, the last with the reason `many`: the log keeps only so many entries, and a
  neighbour must not be able to push out what the phones did.
* What waits on the person (permission prompts, approvals, routine calls held for them) is listed
  on the page with a line saying to answer Eris in words. Answering through her is #1288's; the
  page has no buttons that approve.
* The page has no microphone of its own: browsers give one to secure contexts only. The phone's
  keyboard dictation speaks for it, and the phone reads her answers aloud when the person wants.

### Consequences

* Good, because the person pairs a phone in seconds, with no app, account or warning.
* Good, because the network never sees the key or what is said: a neighbour on the same Wi-Fi sees
  sealed bytes, and a request sealed for one path cannot be replayed on another.
* Bad, because a sealed page over plain HTTP is not a browser's secure context: no microphone, no
  service worker, and the person cannot see the sealing in the address bar.
* Bad, because the page's script comes over plain HTTP: someone who can change traffic on the
  local network could serve another script on the next load. The key in local storage is the
  phone's own; Remove in Settings › Phone ends it at once. A relay through endue AI over HTTPS
  replaces this when it comes.
* Bad, because the phone's own key is sealed with the code's as it is handed over: someone who has a
  picture of the code and also recorded that request on the network can open it.
* Bad, because the desk's process now listens on the network while the page is on: the OS may ask
  the person to allow it the first time.

## More Information

Issue #1278, epic #1289. Answers in words: #1288. The core's grants for the runtime: ADR 0072. The
page: `desktop/phone/`; the server: `crates/desk-phone/`.
