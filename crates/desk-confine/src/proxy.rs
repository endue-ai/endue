//! The proxy a confined process reaches the network through: the only port its sandbox lets it
//! connect to. It takes HTTP CONNECT (HTTPS and any TCP) and plain HTTP requests in absolute form,
//! asks the host check about each host and port, and refuses the rest with 403 and a report. A name
//! it lets through that leads to this computer's own address is asked about once more, as that
//! address: the services here are reached only where they are granted themselves ([`crate::leads`]).
//! A plain request goes out with `Connection: close`, so one connection never reaches a second host.

use std::io::{self, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs as _};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use crate::{HostCheck, OnRefusal, Refusal, leads};

/// The longest request head read, in bytes.
const HEAD: usize = 64 * 1024;
/// How long a connection to a host may take.
const DIAL: Duration = Duration::from_secs(15);
/// What a refusal's body starts with, in small letters: a program that prints what it is answered
/// shows it.
pub const TURNED_AWAY: &str = "endue turned this connection away";

/// A running proxy on a local port. Dropping it stops taking connections; open tunnels end with
/// their ends.
pub struct Proxy {
    port: u16,
    stop: Arc<AtomicBool>,
}

impl Proxy {
    /// Listen on `127.0.0.1` on a free port.
    pub fn start(check: HostCheck, refused: OnRefusal) -> io::Result<Self> {
        Self::start_on(0, check, refused)
    }

    /// Listen on `127.0.0.1` on `port` (0: a free one): again on the port a program that outlived
    /// the desk was given, the only one its sandbox lets it reach.
    pub fn start_on(port: u16, check: HostCheck, refused: OnRefusal) -> io::Result<Self> {
        let listener = TcpListener::bind(("127.0.0.1", port))?;
        let port = listener.local_addr()?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let stopping = Arc::clone(&stop);
        thread::Builder::new()
            .name("desk-confine-proxy".to_owned())
            .spawn(move || {
                for client in listener.incoming() {
                    if stopping.load(Ordering::SeqCst) {
                        break;
                    }
                    let Ok(client) = client else { continue };
                    let (check, refused) = (Arc::clone(&check), Arc::clone(&refused));
                    let _ = thread::Builder::new()
                        .name("desk-confine-conn".to_owned())
                        .spawn(move || {
                            let _ = serve(client, &check, &refused);
                        });
                }
            })?;
        Ok(Self { port, stop })
    }

    /// The local port.
    pub fn port(&self) -> u16 {
        self.port
    }

    /// The address for `HTTP_PROXY` and its kin.
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }
}

impl Drop for Proxy {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Wake the accept loop so it sees the flag.
        let _ = TcpStream::connect(("127.0.0.1", self.port));
    }
}

fn serve(mut client: TcpStream, check: &HostCheck, refused: &OnRefusal) -> io::Result<()> {
    let (head, rest) = read_head(&mut client)?;
    let text = String::from_utf8_lossy(&head).into_owned();
    let Some((method, target, version, headers)) = parse(&text) else {
        return reply(&mut client, "400 Bad Request", "400 Bad Request");
    };
    let connect = method.eq_ignore_ascii_case("CONNECT");
    let found = if connect {
        split_host_port(target, 443).map(|(h, p)| (h, p, String::new()))
    } else {
        absolute(target)
    };
    let Some((host, port, path)) = found else {
        return reply(&mut client, "400 Bad Request", "400 Bad Request");
    };
    let host = host.to_ascii_lowercase();
    if !check(&host, port) {
        refused(Refusal::Connect {
            host: host.clone(),
            port,
        });
        let why = format!("{TURNED_AWAY}: this program was not let reach {host}");
        return reply(&mut client, "403 Forbidden", &why);
    }
    let Ok(addresses) = (host.as_str(), port).to_socket_addrs() else {
        return reply(&mut client, "502 Bad Gateway", "502 Bad Gateway");
    };
    // The very addresses looked at here are dialled, so a second answer cannot lead elsewhere.
    let addresses: Vec<SocketAddr> = addresses.collect();
    if let Some(ip) = leads::inside(&host, &addresses)
        && !check(&ip.to_string(), port)
    {
        refused(Refusal::Connect {
            host: ip.to_string(),
            port,
        });
        let why = format!("{TURNED_AWAY}: {host} leads to {ip}, an address of this computer's own");
        return reply(&mut client, "403 Forbidden", &why);
    }
    let mut upstream = match dial(&addresses) {
        Ok(stream) => stream,
        Err(_) => return reply(&mut client, "502 Bad Gateway", "502 Bad Gateway"),
    };
    if connect {
        client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")?;
    } else {
        let mut out = format!("{method} {path} {version}\r\n");
        for line in headers {
            let name = line.split(':').next().unwrap_or_default().trim();
            if !["connection", "proxy-connection", "keep-alive"]
                .iter()
                .any(|h| name.eq_ignore_ascii_case(h))
            {
                out.push_str(line);
                out.push_str("\r\n");
            }
        }
        out.push_str("Connection: close\r\n\r\n");
        upstream.write_all(out.as_bytes())?;
    }
    upstream.write_all(&rest)?;
    pipe(client, upstream)
}

/// The first of `addresses` that answers.
fn dial(addresses: &[SocketAddr]) -> io::Result<TcpStream> {
    let mut last = io::Error::new(io::ErrorKind::NotFound, "no address");
    for address in addresses {
        match TcpStream::connect_timeout(address, DIAL) {
            Ok(stream) => return Ok(stream),
            Err(why) => last = why,
        }
    }
    Err(last)
}

/// Copy both ways until each side ends.
fn pipe(client: TcpStream, upstream: TcpStream) -> io::Result<()> {
    let (mut c_read, mut u_write) = (client.try_clone()?, upstream.try_clone()?);
    let up = thread::spawn(move || {
        let _ = io::copy(&mut c_read, &mut u_write);
        let _ = u_write.shutdown(Shutdown::Write);
    });
    let (mut u_read, mut c_write) = (upstream, client);
    let _ = io::copy(&mut u_read, &mut c_write);
    let _ = c_write.shutdown(Shutdown::Write);
    let _ = up.join();
    Ok(())
}

fn reply(client: &mut TcpStream, status: &str, body: &str) -> io::Result<()> {
    let text = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}\n",
        body.len() + 1
    );
    client.write_all(text.as_bytes())
}

/// The request head up to its blank line, and whatever was read past it.
fn read_head(client: &mut TcpStream) -> io::Result<(Vec<u8>, Vec<u8>)> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        if let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let rest = buf.split_off(end + 4);
            return Ok((buf, rest));
        }
        if buf.len() > HEAD {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "head too long"));
        }
        let n = client.read(&mut chunk)?;
        if n == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        buf.extend_from_slice(&chunk[..n]);
    }
}

type Head<'a> = (&'a str, &'a str, &'a str, Vec<&'a str>);

fn parse(text: &str) -> Option<Head<'_>> {
    let mut lines = text.split("\r\n").filter(|l| !l.is_empty());
    let mut first = lines.next()?.split(' ');
    let (method, target, version) = (first.next()?, first.next()?, first.next()?);
    Some((method, target, version, lines.collect()))
}

/// `http://host[:port]/path` → host, port and the path to send.
fn absolute(target: &str) -> Option<(String, u16, String)> {
    let rest = target.strip_prefix("http://")?;
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    let (host, port) = split_host_port(authority, 80)?;
    Some((host, port, path.to_owned()))
}

fn split_host_port(authority: &str, default: u16) -> Option<(String, u16)> {
    let authority = authority.rsplit('@').next()?;
    if let Some(rest) = authority.strip_prefix('[') {
        let (host, after) = rest.split_once(']')?;
        let port = match after.strip_prefix(':') {
            Some(port) => port.parse().ok()?,
            None => default,
        };
        return Some((host.to_owned(), port));
    }
    match authority.rsplit_once(':') {
        Some((host, port)) => Some((host.to_owned(), port.parse().ok()?)),
        None => Some((authority.to_owned(), default)),
    }
    .filter(|(host, _)| !host.is_empty())
}
