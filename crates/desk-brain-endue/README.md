# desk-brain-endue

endue AI client, built only against the public `specs/brain` contract. The base URL comes from
configuration (`DESK_BRAIN_URL` in the app); in development it points at `examples/brain-echo`.

Layer: Rust core (see `docs/architecture.md`). http on std's `TcpStream`; https over rustls with the
system's roots (`ureq`, as desk-sys). endue AI gets the signed-in endue ID token (ADR 0089).

## Public API

- `HttpBrain::new(base_url)`, `with_token(token)`, `with_token_source(source)` (asked on every
  request, none while it answers `None`), `base_url()`; implements `desk_brain::Brain`.
  Connection failures and broken streams are `BrainFailure::Unreachable`; error bodies become
  `BrainFailure::Refused`.
- `http`: the transport, the local brains' too. `Endpoint::parse` (http or https), `send(endpoint,
  token, method, path, body)`, `send_waiting` with its own read timeout and `send_until`, over http, which
  a flag ends at once (ADR 1008), `Response::{json, text, events, lines, is_event_stream}`. Chunked or sized bodies, Server-Sent Events or newline-delimited
  JSON. http opens a connection for each request; https (`tls.rs`) keeps them for the next ones, up to
  110 s of quiet and never over the computer's sleep or a change of its network (ADR 0981). Whoever
  stops reading at an answer's own last word calls `Events::over`, or its connection is lost, and may
  ask again what failed as `lost`.

## Testing

```bash
cargo test -p desk-brain-endue
cargo test -p desk-brain --test conformance --test directory   # against examples/brain-echo
```
