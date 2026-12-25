//! Reading the system sandbox's refusals out of the system log. The kernel writes an entry such as
//! `Sandbox: node(4242) deny(1) file-read-data /Users/a/secret` for each refusal, followed by the
//! profile's message, its tag: on the same line or, on newer systems, on the next. An entry without
//! the tag is another process's and is ignored.

use std::path::PathBuf;

use serde_json::Value;

use crate::Refusal;

/// What an entry of the log says, from the line `log stream --style ndjson` prints for it, which
/// holds all of it however many lines it has. None for a line that is no entry, as the stream's
/// first.
pub fn message(line: &str) -> Option<String> {
    let entry: Value = serde_json::from_str(line).ok()?;
    Some(entry.get("eventMessage")?.as_str()?.to_owned())
}

/// The refusal an entry of the log tells of, when it carries `tag`.
pub fn parse(entry: &str, tag: &str) -> Option<Refusal> {
    if tag.is_empty() || !entry.contains(tag) {
        return None;
    }
    let at = entry.find(" deny(")?;
    let rest = &entry[at + " deny(".len()..];
    let rest = rest.split_once(')')?.1.trim_start();
    let (operation, target) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
    let target = target.replace(tag, "");
    let target = target.trim();
    let refusal = if operation.starts_with("file-write") {
        Refusal::Write(PathBuf::from(target))
    } else if operation.starts_with("file-read") {
        Refusal::Read(PathBuf::from(target))
    } else if operation.starts_with("network-outbound") {
        address(target).map_or_else(
            || Refusal::Other(format!("{operation} {target}")),
            |(host, port)| Refusal::Connect { host, port },
        )
    } else if operation.starts_with("network-bind") || operation.starts_with("network-inbound") {
        // A server of its own: what it lacks is a local port.
        address(target).map_or_else(
            || Refusal::Other(format!("{operation} {target}")),
            |(_, port)| Refusal::Connect {
                host: "localhost".to_owned(),
                port,
            },
        )
    } else {
        Refusal::Other(format!("{operation} {target}").trim().to_owned())
    };
    Some(refusal)
}

/// `1.2.3.4:443` or `[::1]:80` or `*:443`; a socket path is not one.
fn address(target: &str) -> Option<(String, u16)> {
    let target = target.split_whitespace().next()?;
    if target.starts_with('/') {
        return None;
    }
    let (host, port) = target.rsplit_once(':')?;
    let host = host.trim_start_matches('[').trim_end_matches(']');
    Some((host.to_owned(), port.parse().ok()?))
}
