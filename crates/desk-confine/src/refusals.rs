//! Reading the system sandbox's refusals out of the system log. The kernel writes a line such as
//! `Sandbox: node(4242) deny(1) file-read-data /Users/a/secret` for each refusal, followed by the
//! profile's message, its tag. A line without the tag is another process's and is ignored.

use std::path::PathBuf;

use crate::Refusal;

/// The refusal one log line tells of, when it carries `tag`.
pub fn parse(line: &str, tag: &str) -> Option<Refusal> {
    if tag.is_empty() || !line.contains(tag) {
        return None;
    }
    let at = line.find(" deny(")?;
    let rest = &line[at + " deny(".len()..];
    let rest = rest.split_once(')')?.1.trim_start();
    let (operation, target) = rest.split_once(' ').unwrap_or((rest, ""));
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
