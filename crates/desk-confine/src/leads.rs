//! Where a host leads. A grant names hosts by name; a name the network answers with this computer's
//! own address (loopback, an unspecified address) or a link-local one (where a cloud machine's
//! metadata lives) would reach services that only this computer was meant to reach. So such an answer
//! counts for no name but `localhost` and its subdomains; an address written as the host, which a
//! grant names itself, goes as it is. A name on the local network (a NAS, an intranet host) keeps
//! working: private ranges are not this computer's own. One rule, for the desk's own connections
//! (`desk_sys::net`) and for those of a confined program ([`crate::proxy`]).

use std::net::{IpAddr, Ipv4Addr, SocketAddr};

/// `ip` as what a connection to it reaches: an IPv4 address written as an IPv6 one (mapped
/// `::ffff:a.b.c.d`, compatible `::a.b.c.d`, or `64:ff9b::a.b.c.d`, which a NAT64 network turns back)
/// is that IPv4 address.
pub fn plain(ip: IpAddr) -> IpAddr {
    let IpAddr::V6(v6) = ip else { return ip };
    // `::` and `::1` would read as the compatible 0.0.0.0 and 0.0.0.1.
    if v6.is_unspecified() || v6.is_loopback() {
        return ip;
    }
    if v6.segments()[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
        let [.., a, b, c, d] = v6.octets();
        return IpAddr::V4(Ipv4Addr::new(a, b, c, d));
    }
    v6.to_ipv4().map_or(ip, IpAddr::V4)
}

/// Whether `ip` is this computer's own, or link-local.
pub fn own(ip: IpAddr) -> bool {
    match plain(ip) {
        IpAddr::V4(v4) => v4.is_loopback() || v4.octets()[0] == 0 || v4.is_link_local(),
        IpAddr::V6(v6) => {
            v6.is_loopback() || v6.is_unspecified() || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Whether `host` is a name (not an address, not `localhost`) whose answer is held to [`own`].
pub fn named(host: &str) -> bool {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let lower = bare.trim_end_matches('.').to_ascii_lowercase();
    bare.parse::<IpAddr>().is_err() && lower != "localhost" && !lower.ends_with(".localhost")
}

/// The address of this computer's own that the name `host` leads to among `addresses`, the answer
/// for it, if there is one.
pub fn inside(host: &str, addresses: &[SocketAddr]) -> Option<IpAddr> {
    let at = addresses.iter().find(|address| own(address.ip()))?;
    named(host).then(|| plain(at.ip()))
}

#[cfg(test)]
mod tests {
    use super::{inside, named, own, plain};
    use std::net::{IpAddr, SocketAddr};

    fn ip(text: &str) -> IpAddr {
        text.parse().unwrap()
    }

    #[test]
    fn an_ipv4_address_is_itself_however_it_is_written() {
        for (written, meant) in [
            ("127.0.0.1", "127.0.0.1"),
            ("::ffff:127.0.0.1", "127.0.0.1"),
            ("::127.0.0.1", "127.0.0.1"),
            ("64:ff9b::7f00:1", "127.0.0.1"),
            ("64:ff9b::a9fe:a9fe", "169.254.169.254"),
            ("::ffff:8.8.8.8", "8.8.8.8"),
            ("::", "::"),
            ("::1", "::1"),
            ("64:ff9b:1::7f00:1", "64:ff9b:1::7f00:1"),
            ("2606:4700::1111", "2606:4700::1111"),
        ] {
            assert_eq!(plain(ip(written)), ip(meant), "{written}");
        }
    }

    #[test]
    fn this_computers_own_addresses_are_known_in_every_writing() {
        for mine in [
            "127.0.0.1",
            "127.255.255.254",
            "0.0.0.0",
            "0.1.2.3",
            "169.254.169.254",
            "::1",
            "::",
            "fe80::1",
            "febf::1",
            "::ffff:127.0.0.1",
            "::ffff:0.0.0.0",
            "::127.0.0.1",
            "64:ff9b::7f00:1",
        ] {
            assert!(own(ip(mine)), "{mine}");
        }
        for other in [
            "10.0.0.1",
            "192.168.1.20",
            "128.0.0.1",
            "1.1.1.1",
            "fec0::1",
            "fd12:3456::1",
            "2606:4700::1111",
            "64:ff9b::101:101",
        ] {
            assert!(!own(ip(other)), "{other}");
        }
    }

    #[test]
    fn only_a_name_is_held_to_where_it_leads() {
        for name in ["example.com", "nas.local", "127.1", "localhost.example.com"] {
            assert!(named(name), "{name}");
        }
        for given in [
            "localhost",
            "LocalHost.",
            "app.localhost",
            "127.0.0.1",
            "::1",
            "[::1]",
        ] {
            assert!(!named(given), "{given}");
        }
    }

    #[test]
    fn a_name_that_leads_inside_says_where() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        let (out, home) = (at("1.1.1.1:443"), at("[::ffff:127.0.0.1]:443"));
        // One such answer among others is enough: any of them may be the one that connects.
        assert_eq!(inside("example.com", &[out, home]), Some(ip("127.0.0.1")));
        assert_eq!(inside("example.com", &[out]), None);
        assert_eq!(inside("example.com", &[]), None);
        assert_eq!(inside("nas.local", &[at("192.168.1.20:80")]), None);
        assert_eq!(inside("localhost", &[at("127.0.0.1:80")]), None);
        assert_eq!(inside("127.0.0.1", &[at("127.0.0.1:80")]), None);
        assert_eq!(inside("[::1]", &[at("[::1]:80")]), None);
    }
}
