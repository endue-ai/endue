//! Where a name may lead. A grant names hosts by name; a name the network answers with this
//! computer's own address (loopback, an unspecified address) or a link-local one (where a cloud
//! machine's metadata lives) would reach services that only this computer was meant to reach. Such
//! an answer is refused for every name but `localhost` and its subdomains; an address written as
//! the host, which a grant names itself, goes as it is. A name on the local network (a NAS, an
//! intranet host) keeps working: private ranges are not this computer's own.

use std::fmt;
use std::net::{IpAddr, SocketAddr};

use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::NextTimeout;

/// Whether `ip` is this computer's own, or link-local.
pub fn own(ip: IpAddr) -> bool {
    let ip = match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        v4 => v4,
    };
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_unspecified() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            v6.is_loopback() || v6.is_unspecified() || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Whether `host` is a name (not an address, not `localhost`) whose answer is held to `own`.
pub fn named(host: &str) -> bool {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let lower = bare.trim_end_matches('.').to_ascii_lowercase();
    bare.parse::<IpAddr>().is_err() && lower != "localhost" && !lower.ends_with(".localhost")
}

/// Why `addresses`, the answer for `host`, are refused, if they are.
pub fn refused(host: &str, addresses: &[SocketAddr]) -> Option<String> {
    let at = addresses.iter().find(|a| own(a.ip()))?;
    named(host).then(|| {
        format!(
            "{host} leads to {}, an address of this computer's own: name it as an address to reach it",
            at.ip()
        )
    })
}

/// The system's resolver, with `refused` applied to every answer.
#[derive(Default)]
pub(crate) struct Guarded(DefaultResolver);

impl fmt::Debug for Guarded {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Guarded")
    }
}

impl Resolver for Guarded {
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
    use super::{named, own, refused};
    use std::net::SocketAddr;

    #[test]
    fn a_name_never_leads_to_this_computers_own_address() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        assert!(refused("api.example.com", &[at("127.0.0.1:443")]).is_some());
        assert!(refused("api.example.com", &[at("[::ffff:127.0.0.1]:443")]).is_some());
        assert!(refused("api.example.com", &[at("169.254.169.254:80")]).is_some());
        assert!(refused("api.example.com", &[at("[fe80::1]:80")]).is_some());
        assert!(refused("nas.local", &[at("192.168.1.20:80")]).is_none());
        assert!(refused("localhost", &[at("127.0.0.1:11434")]).is_none());
        assert!(refused("127.0.0.1", &[at("127.0.0.1:11434")]).is_none());
        assert!(refused("[::1]", &[at("[::1]:80")]).is_none());
        assert!(!named("app.localhost") && named("example.com"));
        assert!(!own("10.0.0.1".parse().unwrap()));
    }
}
