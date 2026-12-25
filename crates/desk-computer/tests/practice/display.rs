//! A display of the checks' own on Linux: `Xvfb`, an X server that draws to memory. What the
//! checks press and type never reaches the session of whoever runs them.

use std::io::{BufRead as _, BufReader};
use std::process::{Child, Command, Stdio};

/// Two displays side by side fit on it.
const SCREEN: &str = "2560x800x24";

pub struct OwnDisplay {
    server: Child,
    /// For `DISPLAY`.
    pub name: String,
}

impl OwnDisplay {
    /// None where `Xvfb` is not installed.
    pub fn open() -> Option<Self> {
        let mut server = Command::new("Xvfb")
            .args(["-displayfd", "1", "-screen", "0", SCREEN])
            .args(["-nolisten", "tcp"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let mut number = String::new();
        let said = server.stdout.take()?;
        let read = BufReader::new(said).read_line(&mut number);
        let number = number.trim();
        assert!(
            read.is_ok() && !number.is_empty(),
            "Xvfb ended before it had a display: {:?}",
            server.wait()
        );
        let name = format!(":{number}");
        Some(Self { server, name })
    }
}

impl Drop for OwnDisplay {
    fn drop(&mut self) {
        let _ = self.server.kill();
        let _ = self.server.wait();
    }
}
