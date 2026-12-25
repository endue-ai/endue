//! No name leads to this computer's own address: the rule is `desk_confine::leads`, one for the desk's
//! own connections, here, and for those of a confined program. The resolver of each connection holds
//! every answer to it, so a name cannot lead there between a check and the connection.

use std::fmt;
use std::net::SocketAddr;

use desk_confine::leads;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::NextTimeout;

/// Why `addresses`, the answer for `host`, are refused, if they are.
pub fn refused(host: &str, addresses: &[SocketAddr]) -> Option<String> {
    leads::inside(host, addresses).map(|ip| {
        format!(
            "{host} leads to {ip}, an address of this computer's own: name it as an address to reach it"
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
    use super::refused;
    use std::net::SocketAddr;

    #[test]
    fn a_name_never_leads_to_this_computers_own_address() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        assert!(refused("api.example.com", &[at("127.0.0.1:443")]).is_some());
        assert!(refused("api.example.com", &[at("[::ffff:127.0.0.1]:443")]).is_some());
        assert!(refused("api.example.com", &[at("[64:ff9b::7f00:1]:443")]).is_some());
        assert!(refused("api.example.com", &[at("169.254.169.254:80")]).is_some());
        assert!(refused("api.example.com", &[at("[fe80::1]:80")]).is_some());
        assert!(refused("nas.local", &[at("192.168.1.20:80")]).is_none());
        assert!(refused("localhost", &[at("127.0.0.1:11434")]).is_none());
        assert!(refused("127.0.0.1", &[at("127.0.0.1:11434")]).is_none());
        assert!(refused("[::1]", &[at("[::1]:80")]).is_none());
    }
}
