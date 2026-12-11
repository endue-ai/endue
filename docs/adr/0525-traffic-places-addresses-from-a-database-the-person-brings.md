---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Traffic places addresses from a database the person brings

Builds on ADR 0449 (what Traffic reads), ADR 0041 (ranged reads), ADR 0125 (the Trash is the only
removal), ADR 0356 (an append keeps no version) and ADR 0382 (a download starts from a review).

## Context and Problem Statement

Traffic lists the addresses outside that programs reach. A person reads "Wellington, New Zealand" and
"Example Net" faster than `192.0.2.10`, and #855's globe needs a position. A lookup service would learn
every address the computer talks to, and the repository may not carry a third party's database. Where
do places come from?

## Decision Drivers

* Placing an address sends nothing anywhere
* No address database in the repository or the app, and the source's licence honoured on screen
* A file that is not a database, or is damaged, never replaces one that works
* Without a database every other part of Traffic still works

## Considered Options

* A lookup service, asked per address
* A database shipped with the app
* A database in the open `.mmdb` format that the person chooses or downloads, read on this computer

## Decision Outcome

Chosen option: "a database the person brings", because it is the only one that sends no address and
ships no one's data.

* **The reader** is Traffic's own (`ui/mmdb.js`): the metadata at the end of the file, the search tree
  (records of 24, 28 or 32 bits, IPv4 inside an IPv6 tree) and the data section, each read as a range
  with `fs.read` and kept in 8 KiB blocks (4 MiB at most). A file without metadata, with a tree cut off
  or an unknown record size is refused with a code. Private, loopback, link-local, multicast and
  reserved ranges are never looked up. Answers are kept by address, 20,000 at most, and forgotten when
  the files change.
* **Two kinds**: places (country, region, city, position) and networks (number, organisation). A file
  may answer both. Which files are in use, their source and attribution is one value in the app's
  store; the files are `~/.endue/traffic/places/<kinds>-<build date>.mmdb`.
* **Bringing one** is the person's act. A chosen file is read under the dialog's grant, copied in, and
  used once the copy reads. A download is offered from `ui/place-sources.json` (DB-IP's Country Lite and
  ASN Lite, CC BY 4.0; City Lite is over the bridge's 64 MiB and is brought with the dialog); its review
  shows the address, size, licence and attribution and makes no call. Its button asks for that source's
  hosts as a lasting grant, then fetches once; a 404 fetches the month before. The gzip is opened with
  the platform's `DecompressionStream`, checked in memory, written in parts (the first write creates
  the file, the rest append), read back, and only then put in use. What it replaces goes to the Trash.
* **On screen**: a place is "Around …" with the database's date and attribution beside the list, a
  destination without one is "Unplaced", and a file older than 90 days says so and offers the same
  review. Nothing updates by itself.

### Consequences

* Good, because looking up a thousand addresses makes only ranged reads of one local file.
* Good, because the person sees, before anything is fetched, from where, how much and under which
  licence.
* Bad, because the free sources offered answer countries and networks only; a city needs a file the
  person brings.
* Bad, because a download is one `net.fetch`: no progress and no stop part-way. Cancel throws the answer
  away when it comes.
* Bad, because places are as old as the file, and the window can only say so.

## More Information

[Issue #854](https://github.com/endue-ai/endue/issues/854), part of
[#852](https://github.com/endue-ai/endue/issues/852); `apps/traffic/README.md`.
