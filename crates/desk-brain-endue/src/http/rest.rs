//! What is left of a body after its answer was whole: read aside to its end, which is what lets its
//! connection serve the next request (ADR 0981).

use std::io::{self, BufRead, Read};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

/// How many bodies are read aside at once: as many as one host keeps connections for. A server that
/// never ends its bodies holds this many threads and no more.
const MOST: usize = 3;
/// How much a body may go on for after its answer was whole; one that goes on longer is dropped with
/// its connection.
const REST: u64 = 64 * 1024;

/// How many bodies are being read aside for the same kept connections.
#[derive(Default)]
pub(crate) struct Aside(AtomicUsize);

impl Aside {
    /// Read `body` to its end on a thread of its own.
    pub(super) fn read(self: &Arc<Self>, body: Box<dyn BufRead + Send>) {
        let free = |reading| (reading < MOST).then_some(reading + 1);
        let taken = self.0.try_update(Ordering::SeqCst, Ordering::SeqCst, free);
        if taken.is_err() {
            return;
        }
        let place = Place(Arc::clone(self));
        let read = move || {
            let _place = place;
            // Whatever goes wrong here costs the next request a new connection and nothing else.
            let _ = io::copy(&mut body.take(REST), &mut io::sink());
        };
        let _ = thread::Builder::new()
            .name("brain-rest".to_owned())
            .spawn(read);
    }
}

/// One of the `MOST` places, free again when dropped.
struct Place(Arc<Aside>);

impl Drop for Place {
    fn drop(&mut self) {
        self.0.0.fetch_sub(1, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use std::io::BufReader;
    use std::sync::mpsc::{Receiver, Sender, channel};
    use std::time::{Duration, Instant};

    use super::*;

    /// A body that goes on only while `more` says so, and ends when nobody says anything any more.
    struct Slow(Receiver<()>);

    impl Read for Slow {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            Ok(if self.0.recv().is_ok() { buf.len() } else { 0 })
        }
    }

    fn slow() -> (Sender<()>, Box<dyn BufRead + Send>) {
        let (more, said) = channel();
        (more, Box::new(BufReader::new(Slow(said))))
    }

    fn until(aside: &Aside, count: usize) -> bool {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(5) {
            if aside.0.load(Ordering::SeqCst) == count {
                return true;
            }
            thread::sleep(Duration::from_millis(2));
        }
        false
    }

    #[test]
    fn bodies_that_never_end_hold_a_few_threads_and_no_more() {
        let reading = Arc::<Aside>::default();
        let mut held = Vec::new();
        for _ in 0..MOST + 4 {
            let (more, body) = slow();
            reading.read(body);
            held.push(more);
        }
        assert_eq!(reading.0.load(Ordering::SeqCst), MOST);
        // One that is not read aside is dropped at once, with its connection.
        assert!(held[MOST].send(()).is_err());
        held.clear();
        assert!(
            until(&reading, 0),
            "the places are free once the bodies end"
        );
        let (more, body) = slow();
        reading.read(body);
        assert_eq!(reading.0.load(Ordering::SeqCst), 1);
        drop(more);
        assert!(until(&reading, 0));
    }

    #[test]
    fn a_body_that_goes_on_and_on_is_dropped() {
        let reading = Arc::<Aside>::default();
        let (more, body) = slow();
        reading.read(body);
        let started = Instant::now();
        while more.send(()).is_ok() {
            assert!(started.elapsed() < Duration::from_secs(5));
        }
        assert!(until(&reading, 0));
    }

    #[test]
    fn a_body_that_fails_frees_its_place() {
        let reading = Arc::<Aside>::default();
        struct Cut;
        impl Read for Cut {
            fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
                Err(io::Error::from(io::ErrorKind::ConnectionReset))
            }
        }
        reading.read(Box::new(BufReader::new(Cut)));
        assert!(until(&reading, 0));
    }
}
