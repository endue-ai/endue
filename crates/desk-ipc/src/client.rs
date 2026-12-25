//! `Client`: the CLI's end of the socket. One request at a time; events that arrive while it waits for
//! an answer are kept for `next_event`.

use std::collections::VecDeque;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::Duration;

use desk_bridge::{BridgeEvent, BridgeRequest, BridgeResponse, RequestId};

use crate::wire::{self, Incoming};

/// A connection to a running desk, as the caller `cli`.
pub struct Client {
    reader: BufReader<UnixStream>,
    writer: UnixStream,
    events: VecDeque<(BridgeEvent, String)>,
}

impl Client {
    /// Connect to the desk serving `path`. `NotFound` or `ConnectionRefused` mean no desk runs there.
    pub fn connect(path: &Path) -> io::Result<Self> {
        let stream = UnixStream::connect(path)?;
        Ok(Self {
            reader: BufReader::new(stream.try_clone()?),
            writer: stream,
            events: VecDeque::new(),
        })
    }

    /// Send `request` and wait for the answer with its id.
    pub fn call(&mut self, request: BridgeRequest) -> io::Result<BridgeResponse> {
        self.call_line(request).map(|(answer, _)| answer)
    }

    /// [`Client::call`], with the answer line as the desk sent it (without its `\n`).
    pub fn call_line(&mut self, request: BridgeRequest) -> io::Result<(BridgeResponse, String)> {
        let id = wire::request_id(&request);
        self.writer
            .write_all(wire::request_line(&request)?.as_bytes())?;
        self.answer(id)
    }

    /// Call as `agent:<agent>` from now on, with that agent's grants, allowlist, prompts and
    /// approvals (ADR 0086). The desk answers `{ caller }`, or `invalid_params` for an id it cannot
    /// name and for a connection that calls as an agent already.
    pub fn become_agent(&mut self, id: RequestId, agent: &str) -> io::Result<BridgeResponse> {
        self.writer
            .write_all(wire::agent_line(id, agent).as_bytes())?;
        self.answer(id).map(|(answer, _)| answer)
    }

    /// Stop waiting for the desk after `timeout` (`None`: wait as long as it takes). A read that
    /// times out fails with `WouldBlock` or `TimedOut`, and a line that was half read is lost, so a
    /// caller gives up on the connection then.
    pub fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        self.reader.get_ref().set_read_timeout(timeout)
    }

    /// The answer with `id`; events that arrive first are kept for `next_event`.
    fn answer(&mut self, id: RequestId) -> io::Result<(BridgeResponse, String)> {
        loop {
            match self.receive()? {
                Incoming::Answer(answer, line) if wire::answer_id(&answer) == id => {
                    return Ok((answer, line));
                }
                Incoming::Event(event, line) => self.events.push_back((*event, line)),
                Incoming::Answer(..) | Incoming::Skipped => {}
            }
        }
    }

    /// The next core event: a kept one first, then the next to arrive.
    pub fn next_event(&mut self) -> io::Result<BridgeEvent> {
        self.next_event_line().map(|(event, _)| event)
    }

    /// [`Client::next_event`], with the event line as the desk sent it (without its `\n`).
    pub fn next_event_line(&mut self) -> io::Result<(BridgeEvent, String)> {
        if let Some(kept) = self.events.pop_front() {
            return Ok(kept);
        }
        loop {
            if let Incoming::Event(event, line) = self.receive()? {
                return Ok((*event, line));
            }
        }
    }

    fn receive(&mut self) -> io::Result<Incoming> {
        let mut line = String::new();
        if self.reader.read_line(&mut line)? == 0 {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "the desk closed the connection",
            ));
        }
        wire::incoming(line)
    }
}
