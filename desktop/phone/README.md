# desktop/phone

The page a paired phone opens on the local network to talk to Eris (ADR 0645). `crates/desk-phone`
builds it into the desk: `index.html` with `phone.css`, the design system's tokens, base and
patterns inlined, and the modules joined into one script, so it is one document under a CSP pinned
by hashes. No build step and no dependencies: it runs in the phone's browser as it is.

## Modules

- `seal.js`: ChaCha20-Poly1305 in plain JavaScript (Web Crypto is not offered on a page that is not
  a secure context), checked against RFC 8439 and `vectors.json`, which the desk meets too.
- `api.js`: pairing once from the QR code's fragment (taken out of the address bar) with a key the
  phone makes for itself (kept in local storage), sealed requests, the clock fixed once from the
  desk's answer, the event stream.
- `phone.js`: the page: what waits on the person with the line to answer Eris in words, the
  conversation, her answers read aloud when wanted, Stop, reconnecting.
- `words.js`: its words in the desk's six languages.

The page has no microphone of its own; the phone's keyboard dictation speaks for it. `fake-desk.ts` is
the desk's side of its tests.

## Test

```bash
pnpm exec vitest run desktop/phone
cargo test -p desk-phone
```
