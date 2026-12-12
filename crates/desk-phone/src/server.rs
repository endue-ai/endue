//! The listener (ADR 0645): bound while the page is switched on, each connection on its own thread,
//! at most 32 at once. Stopping it wakes the accept loop, ends every open stream and frees the port.

use std::io;
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

use crate::routes;
use crate::shared::Shared;

/// Connections served at once; more are answered 503.
pub const MAX_CONNECTIONS: usize = 32;

/// A bound listener and its accept thread.
pub struct Server {
    port: u16,
    stop: Arc<AtomicBool>,
}

impl Server {
    /// Bind `bind`:`port` (another free port when `port` is taken) and serve `shared`.
    pub fn start(shared: Arc<Shared>, bind: Ipv4Addr, port: u16) -> io::Result<Self> {
        let listener = match TcpListener::bind((bind, port)) {
            Err(why) if why.kind() == io::ErrorKind::AddrInUse && port != 0 => {
                TcpListener::bind((bind, 0))?
            }
            bound => bound?,
        };
        let port = listener.local_addr()?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let stopping = Arc::clone(&stop);
        let live = Arc::new(AtomicUsize::new(0));
        thread::Builder::new()
            .name("desk-phone-accept".to_owned())
            .spawn(move || accept(&listener, &shared, &stopping, &live))?;
        Ok(Self { port, stop })
    }

    pub fn port(&self) -> u16 {
        self.port
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Wake the accept loop so it sees `stop` and drops the listener.
        let wake = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        let _ = TcpStream::connect_timeout(&wake, Duration::from_millis(200));
    }
}

fn accept(
    listener: &TcpListener,
    shared: &Arc<Shared>,
    stop: &AtomicBool,
    live: &Arc<AtomicUsize>,
) {
    for stream in listener.incoming() {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        let Ok(stream) = stream else {
            thread::sleep(Duration::from_millis(50));
            continue;
        };
        let busy = live.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS;
        let shared = Arc::clone(shared);
        let live = Arc::clone(live);
        let spawned = thread::Builder::new()
            .name("desk-phone-request".to_owned())
            .spawn(move || {
                routes::serve(&shared, &stream, busy);
                live.fetch_sub(1, Ordering::SeqCst);
            });
        if spawned.is_err() {
            thread::sleep(Duration::from_millis(50));
        }
    }
}
