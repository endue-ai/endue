//! The local network (ADR 0645): only a peer on it is answered, only a Host header that names an
//! address or a `.local` name is (a page elsewhere that rebinds its name to this computer is not),
//! and the QR code names this computer's private address on the route to it.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, UdpSocket};

/// Whether `ip` is on this computer or its local network: loopback, the private ranges, link-local,
/// and IPv6's unique local addresses, also written as IPv4-mapped. Carrier-grade NAT (100.64/10) is
/// a provider's network, not the person's, and is not.
pub fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => local_v4(v4),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => local_v4(v4),
            None => local_v6(v6),
        },
    }
}

fn local_v4(ip: Ipv4Addr) -> bool {
    ip.is_loopback() || ip.is_private() || ip.is_link_local()
}

fn local_v6(ip: Ipv6Addr) -> bool {
    let first = ip.segments()[0];
    ip.is_loopback() || (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
}

/// Whether a Host header names this computer as a phone on the local network would: an IPv4 or
/// bracketed IPv6 address, `localhost` or a `.local` name, with an optional port.
pub fn host_ok(host: &str) -> bool {
    let host = host.trim();
    if host.is_empty() || host.len() > 255 {
        return false;
    }
    if let Some(rest) = host.strip_prefix('[') {
        let Some((address, after)) = rest.split_once(']') else {
            return false;
        };
        return address.parse::<Ipv6Addr>().is_ok() && port_ok(after);
    }
    let (name, port) = match host.rsplit_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    if port.is_some_and(|p| !port_ok(&format!(":{p}"))) {
        return false;
    }
    if name.parse::<Ipv4Addr>().is_ok() {
        return true;
    }
    let name = name.to_ascii_lowercase();
    let label = |l: &str| {
        !l.is_empty()
            && l.len() <= 63
            && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            && !l.starts_with('-')
    };
    let local = name == "localhost" || name.ends_with(".local");
    local && name.split('.').all(label)
}

fn port_ok(after: &str) -> bool {
    match after.strip_prefix(':') {
        None => after.is_empty(),
        Some(port) => !port.is_empty() && port.len() <= 5 && port.parse::<u16>().is_ok(),
    }
}

/// This computer's private IPv4 address on the route to the local network: the one the system would
/// send from, first toward the internet, then toward the usual home ranges. Nothing is sent: a UDP
/// socket only chooses its route when it connects. `None` on no local network.
pub fn local_address() -> Option<Ipv4Addr> {
    let probes = [
        "1.1.1.1:80",
        "192.168.0.1:80",
        "10.0.0.1:80",
        "172.16.0.1:80",
    ];
    probes.iter().find_map(|probe| {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
        socket.connect(probe).ok()?;
        match socket.local_addr().ok()?.ip() {
            IpAddr::V4(ip) if ip.is_private() || ip.is_link_local() => Some(ip),
            _ => None,
        }
    })
}
