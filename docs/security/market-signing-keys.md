# Market signing keys

How the keys that sign a signed app market are made, kept, changed and given up. ADR 0836 decided the
mechanism: a signed market signs its `index.json` and `withdrawn.json` with minisign, and the desk reads
them only when one of the keys it ships for that market signed them. This page is the procedure around
those keys. It covers no other key: the updater key (ADR 0054) and the operating systems' code signing
have their own.

No key material belongs here or anywhere in this repository but the public keys in
`crates/desk-core/src/market_sign.rs`. `scripts/market-keys.test.mjs` holds the table below to that file.

## What a desk holds

`shipped()` in `crates/desk-core/src/market_sign.rs` lists, for each signed market, its URL prefix and
the public keys it may sign with: the **current** key first, then the **next** one. A desk accepts an
index or a withdrawn list signed by any key on its list. Nothing takes a key off a desk but installing a
desk version that does not list it: there is no list of revoked keys, and the market cannot take a key
back. Each public key's line names its minisign key id, so a person can match it with what `minisign`
prints.

| Market | Role | Key id |
| --- | --- | --- |
| production | not shipped | the market is not open; a release lists no app market |

A market for development is not in the table, because no build ships its key: a development build trusts
the one its environment names (`DESK_APP_MARKET` with `DESK_APP_MARKET_KEY`), and a release reads
neither. The rest of this page holds for that market too, with the environment in place of a release.

Two things follow. A market can move from its current key to its next one without a release, because
every desk that ships the pair accepts both. And a desk only ever learns a new key from a release, so
how long older desks keep reading a market depends on how far ahead the next key was shipped.

## Who does what

Each step has a person who does it and a different person who confirms it. These are roles, not
names; the maintainers keep the list of who holds each.

- **Key holders**: two maintainers who may make and use a market's secret keys. One does a step, the
  other confirms it.
- **Desk maintainer**: reviews the pull request that changes `market_sign.rs` (CODEOWNERS) and checks
  each key id against the key holders' record.
- **Market operator**: runs the market's signing step, which holds only the current secret key.
- **Release manager**: makes the release that ships a new key list and says in its notes what changed.

## Making the first two keys

For a market that has none (the production market before it opens), and the same way for a market's
missing next key.

1. On a machine that has no network while the keys exist on it, a key holder makes the current key and
   the next one: `minisign -G -p <name>.pub -s <name>.key`, once for each. minisign asks for a password
   and keeps the secret key encrypted with it; each key gets its own long password.
2. The key holder signs a test file with each secret key and checks it with its public key
   (`minisign -S`, then `minisign -V`). The other key holder repeats the check and writes down both key
   ids. This record stays with the key holders, not here.
3. Each secret key is kept in two copies, both encrypted and both off the network: one in the
   maintainers' secret store, one offline in a different place. Each password is kept apart from its
   key. Nobody keeps a plain copy.
4. Only the current secret key goes to the market's signing step, as a protected secret that the step
   alone reads and that AI tokens cannot reach (`AGENTS.md`, Boundaries). The next secret key stays
   offline until it becomes current.
5. A pull request adds both public keys to `shipped()`, current first, each with its key id in a
   comment, and updates the table above. The desk maintainer checks the ids against the record from
   step 2 and approves. The release that carries it is the first one that may read the market.

## Changing keys as planned

Desks ship current key A and next key B. The change goes in this order, and each step waits for the one
before it to be confirmed.

1. **Sign with B.** The market operator switches the signing step to B and publishes a freshly signed
   index and withdrawn list. A key holder confirms that a desk of the oldest release still in use
   reads the market and lists its entries. Every desk that ships the pair keeps working.
2. **Give up A.** Once the switch is confirmed, the key holders destroy every copy of A's secret key,
   and say so to the desk maintainer. A stays on desks' lists until step 3 ships; that is harmless,
   because nobody can sign with it any more.
3. **Make the next key C** as in "Making the first two keys", steps 1 to 4 (C stays offline).
4. **Ship B and C.** A pull request changes the list to B (current) and C (next) and updates the
   table. The desk maintainer checks C's id; the release manager ships it and names the change in the
   release notes.
5. **Wait before C is used.** The market does not sign with C until desks without C have had time to
   update: the maintainers set a date, several releases after step 4, and announce it in the release
   notes from step 4 on. A desk that never updates keeps B and A, and loses the market once it moves
   to C.

## When a key leaks

A leaked key is one whose secret anyone else may hold: a copy found where it should not be, a machine
it lived on compromised, a holder who left without handing back their copies. Whoever finds it tells
the key holders at once; the response starts the same day.

**The current key A leaks.**

1. The market operator switches signing to the next key B and publishes a freshly signed index and
   withdrawn list. Desks that ship the pair accept B.
2. The key holders look for what A signed after the leak could have started. Any bundle that should not
   be there goes into the withdrawn list, signed with B, so desks that read the market turn those apps
   off (ADR 0836, Withdrawals).
3. A pull request removes A and lists B (current) and a new next key C, made as above; the release
   ships as soon as it passes, and its notes say a market key was replaced.
4. Desks on older releases still accept A until they update. Someone holding A can only reach them by
   also answering for the market's address, and even then cannot install the desk's own `endue.` or
   `desk.` apps (ADR 0843).

**The next key B leaks.** Nobody should be signing with it, so nothing changes on the market. A pull
request replaces B with a new next key C and ships in the next release. Until desks update, B is a key
someone else holds and desks accept: treat the release as urgent.

**Both keys leak.** No key the desks trust is safe. The market stops publishing; desks then keep using
the last copy they checked when they cannot reach it. A release ships two new keys, and its notes and
the site tell people to update. Older desks cannot be fixed from the market.

## When a key is lost

A lost key is one nobody can use any more (both copies gone, or a password forgotten), and nobody
else has.

- **The current key is lost.** The market switches to the next key, as in step 1 of a planned change;
  then steps 3 and 4 make and ship a new next key.
- **The next key is lost.** A pull request replaces it with a new one, made as above, in the next
  release. Until then the market has no key to move to, so the current key must not be given up.

## What older desks see

What a desk does depends only on whether the key the market signs with is on its list.

| The desk's list | What the desk does |
| --- | --- |
| Has the key the market signs with | Reads the market, lists its entries and applies its withdrawals |
| Lacks it | `market.list` reports the market as a problem ("its signature does not match any key this desk has for the market") and lists none of its entries, so neither the market page nor Eris offers them. Apps already installed from it keep running, and the desk still checks their folders at start. Withdrawals from the market no longer reach it. |
| Cannot reach the market | Uses the last index and withdrawn list it checked, checked again |
| Gets a list dated more than a day ahead of its clock | Refuses it, says so with both times, and uses the last index and withdrawn list it checked (ADR 0915) |

So a desk that missed a key change loses the market, not its apps, and it stops hearing withdrawals.
That is why the market moves to a key only after the desks that lack it have had time to update (step 5
of a planned change), and why a leak response ships a release at once.

## Limits

- A desk keeps the newest signing time it accepted from a market and refuses anything older. It also
  refuses an index or withdrawn list signed more than a day ahead of its own clock, saying so with
  both times, and keeps serving the copy it read before (ADR 0915). A time it kept earlier that is
  that far ahead is let go. So a list signed with a leaked key and dated ahead locks a desk out of
  the market's genuine lists for at most a day. Letting go of a far time opens one read in which an
  older genuine list could be replayed. An app its market withdrew stays off whatever a later list
  says.
- A desk whose own clock is more than a day behind refuses the market's new lists until its clock is
  set right, and keeps the ones it read before.
