//! A program desk-confine's tests start confined. It does one thing and exits 0 when it worked, 1
//! when it was refused:
//!
//! - `read <path>`: reads the file.
//! - `write <path>`: writes "probe" to the file.
//! - `move <from> <to>`: renames the file or folder.
//! - `connect <host> <port>`: opens a TCP connection directly.
//! - `proxied <host> <port>`: asks the proxy in `HTTPS_PROXY` to CONNECT to it.
//! - `child <op> <args...>`: starts itself with the rest and exits as it does.
//! - `open <path>`: opens the file or device to read, and closes it unread.
//! - `exec <program> <args...>`: runs the program and exits as it does.
//! - `serve`: listens on a local port of its own and connects to it.
//! - `socket <path>`: listens on a Unix socket there and connects to it.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Command, ExitCode};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let arg = |i: usize| args.get(i).cloned().unwrap_or_default();
    let done = match arg(0).as_str() {
        "read" => std::fs::read(arg(1)).map(drop).map_err(|e| e.to_string()),
        "write" => std::fs::write(arg(1), "probe").map_err(|e| e.to_string()),
        "move" => std::fs::rename(arg(1), arg(2)).map_err(|e| e.to_string()),
        "connect" => TcpStream::connect((arg(1).as_str(), port(&arg(2))))
            .map(drop)
            .map_err(|e| e.to_string()),
        "proxied" => proxied(&arg(1), &arg(2)),
        "child" => match std::env::current_exe()
            .and_then(|me| Command::new(me).args(&args[1..]).status())
        {
            Ok(status) if status.success() => Ok(()),
            Ok(_) => Err("the child was refused".to_owned()),
            Err(e) => Err(e.to_string()),
        },
        "open" => std::fs::File::open(arg(1))
            .map(drop)
            .map_err(|e| e.to_string()),
        "exec" => match Command::new(arg(1)).args(args.iter().skip(2)).status() {
            Ok(status) if status.success() => Ok(()),
            Ok(status) => Err(format!("{} ended with {status}", arg(1))),
            Err(e) => Err(e.to_string()),
        },
        "serve" => serve().map_err(|e| e.to_string()),
        "socket" => socket(&arg(1)).map_err(|e| e.to_string()),
        other => Err(format!("no such probe {other}")),
    };
    match done {
        Ok(()) => {
            println!("ok");
            ExitCode::SUCCESS
        }
        Err(why) => {
            println!("refused: {why}");
            ExitCode::from(1)
        }
    }
}

fn serve() -> std::io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let connected = TcpStream::connect(listener.local_addr()?)?;
    listener.accept()?;
    drop(connected);
    Ok(())
}

#[cfg(unix)]
fn socket(path: &str) -> std::io::Result<()> {
    use std::os::unix::net::{UnixListener, UnixStream};
    let listener = UnixListener::bind(path)?;
    let connected = UnixStream::connect(path)?;
    listener.accept()?;
    drop(connected);
    Ok(())
}

#[cfg(not(unix))]
fn socket(path: &str) -> std::io::Result<()> {
    Err(std::io::Error::other(format!("no socket at {path}")))
}

fn port(text: &str) -> u16 {
    text.parse().unwrap_or(0)
}

fn proxied(host: &str, port: &str) -> Result<(), String> {
    let proxy = read_proxy().ok_or("no proxy")?;
    let address = proxy.trim_start_matches("http://").to_owned();
    let mut stream = TcpStream::connect(address).map_err(|e| e.to_string())?;
    write!(
        stream,
        "CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n"
    )
    .map_err(|e| e.to_string())?;
    let mut head = [0u8; 64];
    let n = stream.read(&mut head).map_err(|e| e.to_string())?;
    let head = String::from_utf8_lossy(&head[..n]);
    if head.starts_with("HTTP/1.1 200") {
        Ok(())
    } else {
        Err(head.lines().next().unwrap_or_default().to_owned())
    }
}

#[allow(clippy::disallowed_methods)]
fn read_proxy() -> Option<String> {
    std::env::var("HTTPS_PROXY").ok()
}
