//! Fetches that reach only the public internet (`fetch_public`), for an app Eris made (ADR 0949).
//! Every URL of the call, the first and each redirect, names its host by name, not `localhost`;
//! and no address it connects to is this computer's own (`own`), on a private network (10/8,
//! 172.16/12, 192.168/16, 100.64/10, fc00::/7, fec0::/10, 64:ff9b:1::/48) or a broadcast or multicast
//! one. Without a proxy the resolver of the connection refuses such an answer, so a name cannot lead
//! there between a check and the connection; with one, the proxy resolves the name, so the name is
//! resolved here first and refused the same way.

use std::fmt;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};

use desk_confine::leads::{own, plain};
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::NextTimeout;
use url::{Host, Url};

use crate::{Error, ErrorCode};

/// Whether `ip` is not on the public internet: this computer's own, link-local, on a private or
/// shared network, or a broadcast or multicast address, an IPv4 one also when written as IPv6.
pub fn private(ip: IpAddr) -> bool {
    own(ip)
        || match plain(ip) {
            IpAddr::V4(v4) => {
                let [a, b, ..] = v4.octets();
                v4.is_private()
                    || v4.is_broadcast()
                    || v4.is_multicast()
                    || (a == 100 && (b & 0xc0) == 64)
            }
            IpAddr::V6(v6) => {
                let [a, b, c, ..] = v6.segments();
                (a & 0xfe00) == 0xfc00
                    || (a & 0xffc0) == 0xfec0
                    || [a, b, c] == [0x64, 0xff9b, 1]
                    || v6.is_multicast()
            }
        }
}

/// Why `addresses`, the answer for `host`, are refused to a public-only call, if they are.
pub fn refused(host: &str, addresses: &[SocketAddr]) -> Option<String> {
    let at = addresses.iter().find(|a| private(a.ip()))?;
    Some(format!(
        "{host} leads to {}, which is not on the public internet",
        at.ip()
    ))
}

/// Refuse `url` to a public-only call: its host is an address or `localhost`, or, with the call
/// `proxied`, the name resolves here to an address `refused` names.
pub(crate) fn check(url: &Url, proxied: bool) -> Result<(), Error> {
    let denied = |why: String| Error::new(ErrorCode::PermissionDenied, format!("{url}: {why}"));
    let name = match url.host() {
        Some(Host::Domain(name)) => name.trim_end_matches('.').to_ascii_lowercase(),
        _ => {
            return Err(denied(
                "an address is not reached, only a host by name".to_owned(),
            ));
        }
    };
    if name == "localhost" || name.ends_with(".localhost") {
        return Err(denied("localhost is this computer".to_owned()));
    }
    if !proxied {
        return Ok(());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let addresses: Vec<SocketAddr> = (name.as_str(), port)
        .to_socket_addrs()
        .map_err(|err| Error::new(ErrorCode::IoError, format!("{url}: {err}")))?
        .collect();
    match refused(&name, &addresses) {
        Some(why) => Err(denied(why)),
        None => Ok(()),
    }
}

/// The system's resolver, with `refused` applied to every answer.
#[derive(Default)]
pub(crate) struct Public(DefaultResolver);

impl fmt::Debug for Public {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Public")
    }
}

impl Resolver for Public {
    fn resolve(
        &self,
        uri: &ureq::http::Uri,
        config: &ureq::config::Config,
        timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let addresses = self.0.resolve(uri, config, timeout)?;
        match refused(uri.host().unwrap_or_default(), &addresses) {
            Some(why) => Err(ureq::Error::Io(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                why,
            ))),
            None => Ok(addresses),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{check, private, refused};
    use std::net::{IpAddr, SocketAddr};

    #[test]
    fn only_the_public_internet_is_public() {
        let ip = |text: &str| text.parse::<IpAddr>().unwrap();
        for inside in [
            "127.0.0.1",
            "0.0.0.0",
            "10.0.0.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.20",
            "100.64.0.1",
            "100.127.255.255",
            "169.254.169.254",
            "255.255.255.255",
            "224.0.0.1",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "fd12:3456::1",
            "ff02::1",
            "::ffff:10.0.0.1",
            "::ffff:127.0.0.1",
            "::10.0.0.1",
            "64:ff9b::a00:1",
            "64:ff9b::7f00:1",
            "64:ff9b::6440:1",
            "64:ff9b:1::a00:1",
            "fec0::1",
        ] {
            assert!(private(ip(inside)), "{inside}");
        }
        for outside in [
            "1.1.1.1",
            "172.32.0.1",
            "100.128.0.1",
            "93.184.216.34",
            "2606:4700::1111",
            "::ffff:8.8.8.8",
            "64:ff9b::808:808",
        ] {
            assert!(!private(ip(outside)), "{outside}");
        }
    }

    #[test]
    fn a_name_that_leads_inside_is_refused() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        assert!(refused("api.example.com", &[at("192.168.1.20:443")]).is_some());
        assert!(refused("api.example.com", &[at("1.1.1.1:443"), at("10.0.0.1:443")]).is_some());
        assert!(refused("api.example.com", &[at("1.1.1.1:443")]).is_none());
    }

    #[test]
    fn an_address_or_localhost_is_refused_before_anything_resolves() {
        let url = |text: &str| url::Url::parse(text).unwrap();
        for text in [
            "http://127.0.0.1/",
            "http://10.0.0.1:8080/",
            "http://[::1]/",
            "http://1.1.1.1/",
            "http://localhost:3000/",
            "http://api.localhost/",
            "http://LOCALHOST./",
        ] {
            assert!(check(&url(text), false).is_err(), "{text}");
            assert!(check(&url(text), true).is_err(), "{text}");
        }
        assert!(check(&url("https://api.open-meteo.com/v1"), false).is_ok());
    }
}
