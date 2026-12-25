//! One thread per process hands its output and exit to the caller, in order, exit last.

use std::io::{self, Read};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use super::{Event, Exit, Stream};

/// Once the process has exited, output still in flight gets this long of silence to arrive. A
/// grandchild can keep a pipe open forever, and a Windows PTY only ends when it is closed.
const DRAIN: Duration = Duration::from_millis(100);

/// Output that is already waiting goes out together, up to this much.
const TOGETHER: usize = 64 * 1024;

/// The callback a process reports to.
pub(super) type OnEvent = Box<dyn FnMut(Event) + Send>;

pub(super) enum Message {
    Output(Stream, Vec<u8>),
    /// A reader reached the end of its stream.
    Closed,
    Exited(Exit),
}

/// Start the thread that calls `on_event` for a process with `readers` output streams.
pub(super) fn start(readers: usize, on_event: OnEvent) -> io::Result<Sender<Message>> {
    let (sender, receiver) = mpsc::channel();
    thread::Builder::new()
        .name("desk-proc-events".to_owned())
        .spawn(move || run(&receiver, readers, on_event))?;
    Ok(sender)
}

fn run(receiver: &Receiver<Message>, mut open: usize, mut on_event: OnEvent) {
    let mut exit = None;
    let mut next = None;
    while exit.is_none() || open > 0 {
        let message = match (next.take(), exit) {
            (Some(message), _) => Ok(message),
            (None, None) => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
            (None, Some(_)) => receiver.recv_timeout(DRAIN),
        };
        match message {
            Ok(Message::Output(stream, mut data)) => {
                next = waiting(receiver, stream, &mut data);
                on_event(Event::Output { stream, data });
            }
            Ok(Message::Closed) => open = open.saturating_sub(1),
            Ok(Message::Exited(status)) => exit = Some(status),
            Err(_) => break,
        }
    }
    on_event(Event::Exit(exit.unwrap_or_default()));
}

/// Add to `data` what `stream` has put out meanwhile; hands back the message that is not more of it.
fn waiting(receiver: &Receiver<Message>, stream: Stream, data: &mut Vec<u8>) -> Option<Message> {
    loop {
        match receiver.try_recv().ok()? {
            Message::Output(from, more)
                if from == stream && data.len() + more.len() <= TOGETHER =>
            {
                data.extend_from_slice(&more);
            }
            other => return Some(other),
        }
    }
}

/// Read `source` on a thread of its own until it ends, sending what arrives as `stream` output.
pub(super) fn read(
    mut source: impl Read + Send + 'static,
    stream: Stream,
    sender: Sender<Message>,
) -> io::Result<()> {
    thread::Builder::new()
        .name("desk-proc-read".to_owned())
        .spawn(move || {
            let mut buffer = vec![0; 8192];
            loop {
                match source.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(n) => {
                        if sender
                            .send(Message::Output(stream, buffer[..n].to_vec()))
                            .is_err()
                        {
                            return;
                        }
                    }
                    Err(err) if err.kind() == io::ErrorKind::Interrupted => {}
                    // A PTY reports its end as an error (EIO on Linux) once the program is gone.
                    Err(_) => break,
                }
            }
            let _ = sender.send(Message::Closed);
        })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a process with one stream is reported to have done, all of `messages` waiting.
    fn reported(messages: Vec<Message>) -> Vec<Event> {
        let (sender, receiver) = mpsc::channel();
        for message in messages {
            sender.send(message).unwrap();
        }
        drop(sender);
        let (event, events) = mpsc::channel();
        let on_event = Box::new(move |seen| event.send(seen).unwrap());
        run(&receiver, 1, on_event);
        events.into_iter().collect()
    }

    fn out(stream: Stream, text: &str) -> Message {
        Message::Output(stream, text.as_bytes().to_vec())
    }

    #[test]
    fn output_that_waits_goes_out_together_and_in_order() {
        let mut messages: Vec<Message> = (0..1000)
            .map(|i| out(Stream::Stdout, &format!("{i}\n")))
            .collect();
        messages.push(out(Stream::Stderr, "no"));
        messages.push(out(Stream::Stdout, "end"));
        messages.push(Message::Exited(Exit::default()));
        messages.push(out(Stream::Stdout, "ing"));
        messages.push(Message::Closed);
        let lines: String = (0..1000).map(|i| format!("{i}\n")).collect();
        let said = |stream, text: &str| Event::Output {
            stream,
            data: text.as_bytes().to_vec(),
        };
        assert_eq!(
            reported(messages),
            [
                said(Stream::Stdout, &lines),
                said(Stream::Stderr, "no"),
                said(Stream::Stdout, "end"),
                said(Stream::Stdout, "ing"),
                Event::Exit(Exit::default()),
            ]
        );
    }

    #[test]
    fn one_event_is_bounded() {
        let read = "x".repeat(8000);
        let mut messages: Vec<Message> = (0..100).map(|_| out(Stream::Pty, &read)).collect();
        messages.push(Message::Closed);
        messages.push(Message::Exited(Exit::default()));
        let sizes: Vec<usize> = reported(messages)
            .iter()
            .filter_map(|event| match event {
                Event::Output { data, .. } => Some(data.len()),
                Event::Exit(_) => None,
            })
            .collect();
        assert_eq!(sizes.iter().sum::<usize>(), 100 * 8000);
        assert_eq!(sizes.len(), 13, "{sizes:?}");
        assert!(sizes.iter().all(|size| *size <= TOGETHER), "{sizes:?}");
    }
}
