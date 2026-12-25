//! The official apps of the desk's own release (`desk.apps` in `release.json`, `specs/update/v0`).
//! A desk reads the `release.json` of exactly its own version where releases publish it, checks the
//! updater key's signature over it before it reads a byte of it, and takes a listed bundle only whole
//! and with the listed digest. Every request carries nothing but its URL: the `Transport` takes no
//! other argument. The list is read only when a person or Eris asks for an official app.

use std::collections::BTreeMap;

use semver::Version;

use crate::error::UpdateError;
use crate::generated::ReleaseApp;
use crate::manifest;
use crate::ports::Transport;
use crate::verify::{sha256_hex, verify};
use crate::{GITHUB_RELEASES, LEGACY_RELEASES, RELEASE_BUCKET};

/// The most a listed bundle may hold: the `AppBundle` limit of `specs/market/v0`.
pub const MAX_BUNDLE: u64 = 16 * 1024 * 1024;
/// The longest app id, as `ReleaseAppId` allows.
const MAX_ID: usize = 128;

/// One official app as its release lists it.
pub type OfficialApp = ReleaseApp;

/// A verified copy as it can be kept: where it was read, its bytes and its `.sig`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Kept {
    pub url: String,
    pub bytes: Vec<u8>,
    pub signature: String,
}

/// A copy that did not pass, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Skipped {
    pub url: String,
    pub why: UpdateError,
}

/// The official apps of the desk's own version, from a copy that passed every check.
#[derive(Debug, Clone)]
pub struct Official {
    version: String,
    apps: BTreeMap<String, OfficialApp>,
    kept: Kept,
    skipped: Vec<Skipped>,
    allow_http: bool,
}

/// Where and against what a desk reads its own list: the updater key, its version and the updater's
/// origin (`Config::base`).
#[derive(Debug, Clone, Copy)]
pub struct Lookup<'a> {
    pubkey: &'a str,
    version: &'a str,
    origin: &'a str,
}

/// The official list of `version`, read through `transport` and checked against `pubkey`, from the
/// places a packaged desk looks.
pub fn read(
    transport: &dyn Transport,
    pubkey: &str,
    version: &str,
) -> Result<Official, UpdateError> {
    Lookup::new(pubkey, version).read(transport)
}

impl<'a> Lookup<'a> {
    /// A packaged desk's lookup: the GitHub release of its tag and the release bucket.
    pub fn new(pubkey: &'a str, version: &'a str) -> Self {
        Self {
            pubkey,
            version,
            origin: GITHUB_RELEASES,
        }
    }

    /// The same lookup at the updater's `origin`. endue's GitHub releases (either repository name)
    /// look as `new` does. Any other origin is the only place looked, as a bucket
    /// (`<origin>/releases/<version>/release.json`); an `http://` one on this machine, a development
    /// build's, also allows `http://` bundles on this machine.
    pub fn at(self, origin: &'a str) -> Self {
        Self { origin, ..self }
    }

    /// The URLs of the version's `release.json`, in the order they are tried: the tag, then the
    /// bucket; a pre-release the bucket first. Refused when the version is no SemVer.
    pub fn places(&self) -> Result<Vec<String>, UpdateError> {
        let version = own_version(self.version)?;
        let origin = self.origin.trim_end_matches('/');
        if origin != GITHUB_RELEASES && origin != LEGACY_RELEASES {
            return Ok(vec![format!("{origin}/releases/{version}/release.json")]);
        }
        let tag = format!("{GITHUB_RELEASES}/download/v{version}/release.json");
        let bucket = format!("{RELEASE_BUCKET}/releases/{version}/release.json");
        Ok(if version.pre.is_empty() {
            vec![tag, bucket]
        } else {
            vec![bucket, tag]
        })
    }

    /// Each place in turn until a copy passes. A copy that fails is kept in `skipped` with its URL
    /// and the reason; when none passes, the error says why each failed.
    pub fn read(&self, transport: &dyn Transport) -> Result<Official, UpdateError> {
        let mut skipped = Vec::new();
        for url in self.places()? {
            match fetch(transport, &url).and_then(|kept| self.reread(&kept)) {
                Ok(mut official) => {
                    official.skipped = skipped;
                    return Ok(official);
                }
                Err(why) => skipped.push(Skipped { url, why }),
            }
        }
        Err(none_passed(self.version, &skipped))
    }

    /// A kept copy read again, offline, with every check a fetched one passes.
    pub fn reread(&self, kept: &Kept) -> Result<Official, UpdateError> {
        let own = own_version(self.version)?;
        verify(&kept.bytes, &kept.signature, self.pubkey, None)?;
        let release = manifest::release(&kept.bytes)?;
        let signed = &release.version;
        if Version::parse(signed).ok().as_ref() != Some(&own) {
            return Err(UpdateError::Version(format!(
                "the list is for {signed}, not this desk's {own}"
            )));
        }
        let allow_http = loopback_http(self.origin);
        let apps = release.desk.apps.unwrap_or_default();
        for (id, app) in &apps {
            check_app(id, app, allow_http)?;
        }
        Ok(Official {
            version: own.to_string(),
            apps,
            kept: kept.clone(),
            skipped: Vec::new(),
            allow_http,
        })
    }
}

impl Official {
    /// The desk's own version, which the list is for.
    pub fn version(&self) -> &str {
        &self.version
    }

    /// Where the list was read.
    pub fn url(&self) -> &str {
        &self.kept.url
    }

    /// The listed apps by id; empty when the release lists none.
    pub fn apps(&self) -> &BTreeMap<String, OfficialApp> {
        &self.apps
    }

    /// The list's bytes and signature, to keep and read again with `Lookup::reread`.
    pub fn kept(&self) -> &Kept {
        &self.kept
    }

    /// The copies tried before this one, and why each did not pass.
    pub fn skipped(&self) -> &[Skipped] {
        &self.skipped
    }

    /// The bundle of the listed app `id`, through `transport`, calling `progress(received, size)` as
    /// bytes arrive; the transport is asked for at most the listed size and one byte. Refused, with
    /// nothing returned, when it ends short, runs long or its digest is not the listed one.
    pub fn download(
        &self,
        transport: &dyn Transport,
        id: &str,
        progress: &mut dyn FnMut(u64, u64),
    ) -> Result<Vec<u8>, UpdateError> {
        let app = self.apps.get(id).ok_or_else(|| {
            UpdateError::Nothing(format!("{id} is not an official app of {}", self.version))
        })?;
        check_app(id, app, self.allow_http)?;
        let size = app.size;
        // At most the listed size and one byte: enough to tell a bundle that runs long.
        let limit = size.saturating_add(1);
        let bytes = transport
            .download_at_most(&app.url, limit, &mut |received, _| progress(received, size))?;
        // A length past u64 cannot be the listed size either way.
        let got = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        if got != size {
            let ended = if got < size {
                "ended short"
            } else {
                "ran long"
            };
            return Err(UpdateError::Digest(format!(
                "the bundle of {id} {ended}: {got} bytes, {size} listed"
            )));
        }
        if sha256_hex(&bytes) != app.sha256 {
            return Err(UpdateError::Digest(format!(
                "the bundle of {id} is not the listed one: its sha256 differs"
            )));
        }
        Ok(bytes)
    }
}

/// The copy at `url` and its `.sig`, unchecked.
fn fetch(transport: &dyn Transport, url: &str) -> Result<Kept, UpdateError> {
    let bytes = transport.get(url)?;
    let sig_url = format!("{url}.sig");
    let signature = transport.get(&sig_url).map_err(|e| e.about(&sig_url))?;
    let signature = String::from_utf8(signature)
        .map_err(|_| UpdateError::Signature(format!("{sig_url} is not text")))?;
    Ok(Kept {
        url: url.to_owned(),
        bytes,
        signature,
    })
}

/// The desk's own version: SemVer, without a leading `v`.
fn own_version(version: &str) -> Result<Version, UpdateError> {
    Version::parse(version).map_err(|_| {
        UpdateError::Version(format!(
            "this desk's version \"{version}\" is no SemVer, so it has no official apps"
        ))
    })
}

/// Why no copy passed: each URL and its reason, in the order tried. The kind is the first one that
/// is not the network's, since a copy that arrived and failed says more than one that did not.
fn none_passed(version: &str, skipped: &[Skipped]) -> UpdateError {
    let reasons: Vec<String> = skipped
        .iter()
        .map(|s| format!("{}: {}", s.url, s.why))
        .collect();
    let said = format!(
        "no official list of {version} passed ({})",
        reasons.join("; ")
    );
    let telling = skipped
        .iter()
        .map(|s| &s.why)
        .find(|why| !matches!(why, UpdateError::Network(_)));
    match telling {
        Some(UpdateError::Manifest(_)) => UpdateError::Manifest(said),
        Some(UpdateError::Signature(_)) => UpdateError::Signature(said),
        Some(UpdateError::Version(_)) => UpdateError::Version(said),
        Some(UpdateError::Digest(_)) => UpdateError::Digest(said),
        _ => UpdateError::Network(said),
    }
}

/// One listed app: a desk name, a lowercase sha256, at most 16 MiB, fetched over https.
fn check_app(id: &str, app: &OfficialApp, allow_http: bool) -> Result<(), UpdateError> {
    let refuse = |why: String| {
        Err(UpdateError::Manifest(format!(
            "the official app {id} {why}"
        )))
    };
    if !desk_name(id) {
        return refuse("is not one of the desk's names (endue. or desk.)".to_owned());
    }
    let hex = |c: char| c.is_ascii_digit() || ('a'..='f').contains(&c);
    if app.sha256.len() != 64 || !app.sha256.chars().all(hex) {
        return refuse("has no lowercase sha256 digest".to_owned());
    }
    if app.size > MAX_BUNDLE {
        return refuse(format!("is {} bytes, over 16 MiB", app.size));
    }
    if !(https(&app.url) || allow_http && loopback_http(&app.url)) {
        return refuse(format!("is not served over https ({})", app.url));
    }
    Ok(())
}

/// `ReleaseAppId`: `endue.` or `desk.`, then a lowercase letter or digit, then those, `.` and `-`.
fn desk_name(id: &str) -> bool {
    let rest = id
        .strip_prefix("endue.")
        .or_else(|| id.strip_prefix("desk."));
    let Some(rest) = rest else { return false };
    let first = rest.chars().next();
    id.len() <= MAX_ID
        && first.is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && rest
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '-'))
}

/// An `https://` URL with a host.
fn https(url: &str) -> bool {
    url.strip_prefix("https://")
        .and_then(host)
        .is_some_and(|host| !host.is_empty())
}

/// An `http://` URL to this machine: `localhost` or a loopback address, as the updater allows it.
fn loopback_http(url: &str) -> bool {
    let Some(host) = url.strip_prefix("http://").and_then(host) else {
        return false;
    };
    if let Some(v6) = host.strip_prefix('[').and_then(|h| h.strip_suffix(']')) {
        return v6
            .parse::<std::net::Ipv6Addr>()
            .is_ok_and(|ip| ip.is_loopback());
    }
    host == "localhost"
        || host
            .parse::<std::net::Ipv4Addr>()
            .is_ok_and(|ip| ip.is_loopback())
}

/// The host of what follows a scheme: up to the path, without the port; none with credentials or
/// characters no URL holds there.
fn host(rest: &str) -> Option<&str> {
    let authority = rest.split(['/', '?', '#']).next()?;
    if authority.contains('@') || authority.chars().any(|c| c.is_whitespace() || c == '\\') {
        return None;
    }
    if authority.starts_with('[') {
        let end = authority.find(']')?;
        let port = &authority[end + 1..];
        let numeric = port
            .strip_prefix(':')
            .is_some_and(|p| p.chars().all(|c| c.is_ascii_digit()));
        return (port.is_empty() || numeric).then(|| &authority[..=end]);
    }
    match authority.rsplit_once(':') {
        Some((host, port)) if port.chars().all(|c| c.is_ascii_digit()) => Some(host),
        Some(_) => None,
        None => Some(authority),
    }
}

#[cfg(test)]
mod tests {
    use super::{desk_name, https, loopback_http};

    #[test]
    fn only_the_desks_names() {
        for id in ["endue.database", "desk.terminal", "endue.0-x.y"] {
            assert!(desk_name(id), "{id}");
        }
        let long = format!("endue.{}", "a".repeat(123));
        for id in [
            "acme.tool",
            "endue.",
            "endue.Db",
            "endue._x",
            "Endue.db",
            &long,
        ] {
            assert!(!desk_name(id), "{id}");
        }
        assert!(desk_name(&format!("endue.{}", "a".repeat(122))));
    }

    #[test]
    fn https_with_a_host_and_http_only_to_this_machine() {
        assert!(https(
            "https://github.com/endue-ai/endue/releases/download/v0.6.0/a"
        ));
        assert!(!https("https:///a") && !https("http://github.com/a"));
        assert!(!https("https://user@github.com/a"));
        for url in [
            "http://127.0.0.1:8123/desk",
            "http://localhost/desk",
            "http://[::1]:8123/x",
        ] {
            assert!(loopback_http(url), "{url}");
        }
        for url in [
            "http://127.0.0.1.example.test/x",
            "http://example.test/x",
            "http://localhost@example.test/x",
            "https://127.0.0.1/x",
            "http://[::2]/x",
        ] {
            assert!(!loopback_http(url), "{url}");
        }
    }
}
