//! The device file of local MCP servers (ADR 0423, ADR 0560): `mcp-local.json` in the data folder.
//! It holds the servers saved in Settings on this computer and the init.yaml servers turned off
//! here; init.yaml itself is never written. Only the names of environment variables are kept, never
//! their values. The file is written whole through a file beside it, so a quit never leaves half of
//! one; a file that cannot be read starts empty.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The file's format version.
const VERSION: u32 = 1;

/// One server saved on this device.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct DeviceServer {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) label: Option<String>,
    /// The program to run; empty for a local web service.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) command: String,
    /// The local web service to connect to (Streamable HTTP, ADR 0562), in place of a command.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) url: Option<String>,
    #[serde(default)]
    pub(crate) args: Vec<String>,
    #[serde(default)]
    pub(crate) env: Vec<String>,
    #[serde(default)]
    pub(crate) enabled: bool,
}

impl DeviceServer {
    /// Whether `other` launches the same program the same way: what the person approved.
    pub(crate) fn same_launch(&self, other: &Self) -> bool {
        self.command == other.command
            && self.url == other.url
            && self.args == other.args
            && self.env == other.env
    }
}

/// What `mcp-local.json` holds.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct DeviceFile {
    #[serde(default = "version")]
    pub(crate) version: u32,
    /// Counts every change, so a stale edit can be refused.
    #[serde(default)]
    pub(crate) revision: u64,
    #[serde(default)]
    pub(crate) servers: BTreeMap<String, DeviceServer>,
    /// The init.yaml servers turned off on this device.
    #[serde(default)]
    pub(crate) off: BTreeSet<String>,
    /// The tools the person turned off, by wire name, per server id (ADR 0563).
    #[serde(
        default,
        rename = "toolsOff",
        skip_serializing_if = "BTreeMap::is_empty"
    )]
    pub(crate) tools_off: BTreeMap<String, BTreeSet<String>>,
    /// The names of the secrets kept in the OS keychain, per server id (ADR 0564).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(crate) secrets: BTreeMap<String, BTreeSet<String>>,
    /// Counts each change of a server's secret values, so the supervisor reconnects it.
    #[serde(
        default,
        rename = "secretStamps",
        skip_serializing_if = "BTreeMap::is_empty"
    )]
    pub(crate) secret_stamps: BTreeMap<String, u64>,
}

fn version() -> u32 {
    VERSION
}

/// The device file and where it lives; with no path, it lives in memory only (tests).
#[derive(Default)]
pub(crate) struct LocalMcp {
    pub(crate) path: Option<PathBuf>,
    pub(crate) file: DeviceFile,
}

impl LocalMcp {
    /// The file at `path`, or an empty one when it is missing or cannot be read.
    pub(crate) fn open(path: PathBuf) -> Self {
        let file = read(&path).unwrap_or_default();
        Self {
            path: Some(path),
            file,
        }
    }

    /// Count a change and write the file.
    pub(crate) fn commit(&mut self) {
        self.file.revision += 1;
        self.file.version = VERSION;
        if let Some(path) = &self.path {
            write(path, &self.file);
        }
    }
}

/// A local web service's address, as the desk reaches it (ADR 0562).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Loopback {
    /// What the person approves: `127.0.0.1:<port>` or `localhost:<port>`, as `net:fetch` hosts it.
    pub host: String,
    /// Where the desk connects: the same address on `127.0.0.1`.
    pub connect: String,
}

/// `url` when it is plain http on 127.0.0.1 or localhost, without credentials; None otherwise.
pub fn mcp_loopback(url: &str) -> Option<Loopback> {
    let rest = url.strip_prefix("http://")?;
    let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    if authority.contains('@') || path.chars().any(char::is_whitespace) || url.len() > 2048 {
        return None;
    }
    let (name, port) = match authority.split_once(':') {
        Some((name, port)) => (name, port.parse::<u16>().ok().filter(|p| *p > 0)?),
        None => (authority, 80),
    };
    if name != "127.0.0.1" && name != "localhost" {
        return None;
    }
    Some(Loopback {
        host: format!("{name}:{port}"),
        connect: format!("http://127.0.0.1:{port}{path}"),
    })
}

fn read(path: &Path) -> Option<DeviceFile> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn write(path: &Path, file: &DeviceFile) {
    let Ok(bytes) = serde_json::to_vec_pretty(file) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("mcp");
    let part = path.with_file_name(format!(".{name}.partial"));
    if fs::write(&part, bytes).is_ok() {
        let _ = fs::rename(&part, path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_file_reads_back_and_a_broken_one_starts_empty() {
        let dir = std::env::temp_dir().join(format!("desk-mcp-local-{}", std::process::id()));
        let path = dir.join("mcp-local.json");
        let mut local = LocalMcp::open(path.clone());
        let server = DeviceServer {
            label: None,
            command: "notes-mcp".to_owned(),
            url: None,
            args: vec!["--root".to_owned(), "a b".to_owned()],
            env: vec!["TOKEN".to_owned()],
            enabled: true,
        };
        local.file.servers.insert("notes".to_owned(), server);
        local.file.off.insert("github".to_owned());
        local.commit();
        assert_eq!(LocalMcp::open(path.clone()).file, local.file);
        fs::write(&path, b"{ not json").unwrap();
        assert_eq!(LocalMcp::open(path).file, DeviceFile::default());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn only_plain_http_on_this_computer_is_a_loopback_url() {
        let local = mcp_loopback("http://localhost:4317/mcp").unwrap();
        assert_eq!(local.host, "localhost:4317");
        assert_eq!(local.connect, "http://127.0.0.1:4317/mcp");
        assert_eq!(
            mcp_loopback("http://127.0.0.1").unwrap().host,
            "127.0.0.1:80"
        );
        for refused in [
            "https://127.0.0.1:4317/mcp",
            "http://example.com/mcp",
            "http://user:pw@127.0.0.1:1/",
            "http://127.0.0.1:0/",
            "http://127.0.0.1:99999/",
            "http://127.0.0.1.evil.com/",
            "http://[::1]:4317/",
        ] {
            assert_eq!(mcp_loopback(refused), None, "{refused}");
        }
    }
}
