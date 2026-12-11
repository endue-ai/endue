//! Hearing a confined process's refusals on macOS: `log stream` filtered to the lines that carry
//! its profile's tag, each parsed into a refusal. The stream ends with the confinement.

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::thread;

use crate::{OnRefusal, refusals};

pub(crate) struct Monitor {
    child: Child,
}

impl Monitor {
    pub(crate) fn start(tag: &str, on_refusal: OnRefusal) -> std::io::Result<Self> {
        let predicate = format!("eventMessage CONTAINS \"{tag}\"");
        let mut child = Command::new("/usr/bin/log")
            .args(["stream", "--style", "compact", "--predicate", &predicate])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let stdout = child.stdout.take();
        let tag = tag.to_owned();
        thread::Builder::new()
            .name("desk-confine-log".to_owned())
            .spawn(move || {
                let Some(stdout) = stdout else { return };
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    if let Some(refusal) = refusals::parse(&line, &tag) {
                        on_refusal(refusal);
                    }
                }
            })?;
        Ok(Self { child })
    }
}

impl Drop for Monitor {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
