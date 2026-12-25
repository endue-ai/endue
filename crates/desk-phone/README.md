# desk-phone

The page a paired phone opens on the local network to talk to Eris (ADR 0645). Layer: Rust, in the
desk's process; the core only holds its `PhoneHost` and answers `phone.*` to the runtime alone.
Off until the person turns it on in Settings › Phone; nothing listens while off.

## Public API

- `Phone::new(desk, Options)`: the host. It keeps `phone.json` (mode 0600: the switch, the port,
  the phones and their keys), listens on port 47321 (another free one when taken) once switched
  on, makes pairings (a QR code of `http://<address>:<port>/#<id>.<key>`, one phone within 5
  minutes, at most 8; the code's key only pairs, and the phone brings one of its own), removes
  phones, and implements `desk_core::PhoneHost`: her questions (`asks`, shown first on every page),
  her lines while the person is away (`tell`) and the runtime's verdict on a phone's line
  (`line_taken`, ADR 0646).
- `Desk`: what the server asks of the desk: say a line, stop a turn, what waits on the person, the
  language, a log entry, a change, a line offered to the runtime first while questions wait (2 s,
  then to Eris), the events it follows. `CoreDesk` is it over a `Core`, calling as the runtime
  (`desk`), so a line from the phone is the person's.
- The routes: `GET /` (one document: page, styles and script, its CSP pinned by hashes) and
  `POST /api/pair`, `/api/hello`, `/api/say`, `/api/stop`, `/api/events` (a chunked stream of
  sealed frames: hello, turn, waiting, asks, said, bye). Every body is ChaCha20-Poly1305 with the
  phone's key, bound to the phone, path and direction, with a time (±2 min) and a nonce seen once.
  Peers outside the local ranges and Host headers that are not addresses are refused. A request
  arrives whole within 10 s; past 32 at once, a connection is answered 503 before it is read. Each
  request a phone sealed is one entry of the permission log (`phone:<id>`); of the rest, 60 an hour.

The page itself lives in `desktop/phone/src` and is built into the binary (`page.rs`).

## Test

```bash
cargo test -p desk-phone
```

`tests/support` is a fake desk and a phone that seals over TCP; `tests/seal.rs` meets the page's
vectors (`desktop/phone/src/vectors.json`).
