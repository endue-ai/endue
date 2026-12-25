//! Requests that reach only this computer (`fetch_loopback`), for a submission to a market on it
//! (ADR 0967). Every address the URL's host resolves to is a loopback one (127.0.0.0/8, ::1, or
//! 127.0.0.0/8 written as an IPv6-mapped address): the name is resolved here and refused before
//! anything connects, and the connection's own resolver refuses the same, so a name cannot lead
//! elsewhere between the two. No proxy is used, since a proxy would take the request off this
//! computer, and no redirect is followed: a redirect comes back as the response it is.

use std::fmt;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::OnceLock;
use std::time::Duration;

use ureq::http;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::NextTimeout;
use url::Url;

use super::{OWN_HEADERS, Request, Response, agent_config, call_error, is_one_of, parse};
use crate::{Error, ErrorCode};

/// Whether `ip` is this computer's loopback address.
pub fn loopback(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback(),
        IpAddr::V6(v6) => {
            v6.is_loopback() || v6.to_ipv4_mapped().is_some_and(|v4| v4.is_loopback())
        }
    }
}

/// Why `addresses`, the answer for `host`, are refused to a loopback-only call, if they are: none
/// at all, or any one that is not loopback.
pub fn refused(host: &str, addresses: &[SocketAddr]) -> Option<String> {
    if addresses.is_empty() {
        return Some(format!("{host} leads to no address"));
    }
    let at = addresses.iter().find(|a| !loopback(a.ip()))?;
    Some(format!(
        "{host} leads to {}, which is not this computer",
        at.ip()
    ))
}

/// Make `request` to this computer only, its response whatever its status, a redirect included;
/// a body of at most `max` bytes. `allowed_hosts` is not read: the address is the rule.
pub fn fetch_loopback(request: &Request, max: u64) -> Result<Response, Error> {
    let url = parse(&request.url)?;
    check(&url)?;
    let mut builder = http::Request::builder()
        .method(request.method.as_http())
        .uri(url.as_str());
    for (name, value) in &request.headers {
        let invalid = || Error::new(ErrorCode::InvalidParams, format!("bad header {name:?}"));
        if is_one_of(name, OWN_HEADERS) {
            return Err(invalid());
        }
        let name = http::HeaderName::from_bytes(name.as_bytes()).map_err(|_| invalid())?;
        let value = http::HeaderValue::from_str(value).map_err(|_| invalid())?;
        builder = builder.header(name, value);
    }
    let invalid = |err: http::Error| Error::new(ErrorCode::InvalidParams, format!("{url}: {err}"));
    let result = match request.body.as_deref() {
        Some(body) => run(builder.body(body).map_err(invalid)?, request.timeout),
        None => run(builder.body(()).map_err(invalid)?, request.timeout),
    };
    let mut response = result.map_err(|err| call_error(&url, &err))?;
    let mut headers = std::collections::BTreeMap::new();
    for (name, value) in response.headers() {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        headers.insert(name.as_str().to_owned(), value);
    }
    let body = response
        .body_mut()
        .with_config()
        .limit(max)
        .read_to_vec()
        .map_err(|err| call_error(&url, &err))?;
    Ok(Response {
        status: response.status().as_u16(),
        headers,
        body,
    })
}

/// Refuse `url` unless it is an http or https URL whose host resolves here to loopback only, as
/// `fetch_loopback` does before it connects.
pub fn on_this_computer(url: &str) -> Result<(), Error> {
    check(&parse(url)?)
}

/// Refuse `url` unless every address its host resolves to here is loopback.
fn check(url: &Url) -> Result<(), Error> {
    let denied = |why: String| Error::new(ErrorCode::PermissionDenied, format!("{url}: {why}"));
    let host = url.host_str().unwrap_or_default();
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let port = url.port_or_known_default().unwrap_or(80);
    let addresses: Vec<SocketAddr> = (bare, port)
        .to_socket_addrs()
        .map_err(|err| denied(format!("{host} cannot be resolved here: {err}")))?
        .collect();
    match refused(host, &addresses) {
        Some(why) => Err(denied(why)),
        None => Ok(()),
    }
}

fn run(
    request: http::Request<impl ureq::AsSendBody>,
    timeout: Option<Duration>,
) -> Result<http::Response<ureq::Body>, ureq::Error> {
    let agent = agent();
    let config = agent
        .configure_request(request)
        .timeout_global(timeout)
        .proxy(None);
    agent.run(config.build())
}

/// The agent of loopback calls: redirects never followed, no proxy, and `Loopback` as its resolver.
fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        let connector = ureq::unversioned::transport::DefaultConnector::new();
        ureq::Agent::with_parts(agent_config().build(), connector, Loopback::default())
    })
}

/// The system's resolver, with `refused` applied to every answer.
#[derive(Default)]
struct Loopback(DefaultResolver);

impl fmt::Debug for Loopback {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Loopback")
    }
}

impl Resolver for Loopback {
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
    use super::{fetch_loopback, loopback, refused};
    use crate::ErrorCode;
    use crate::net::{Method, Request};
    use std::io::{Read, Write};
    use std::net::{IpAddr, SocketAddr, TcpListener};

    #[test]
    fn only_this_computers_loopback_is_loopback() {
        let ip = |text: &str| text.parse::<IpAddr>().unwrap();
        for inside in ["127.0.0.1", "127.8.9.10", "::1", "::ffff:127.0.0.1"] {
            assert!(loopback(ip(inside)), "{inside}");
        }
        for outside in [
            "0.0.0.0",
            "10.0.0.1",
            "192.168.1.20",
            "169.254.169.254",
            "203.0.113.9",
            "::",
            "fe80::1",
            "fd00::1",
            "::ffff:10.0.0.1",
            "2001:db8::1",
        ] {
            assert!(!loopback(ip(outside)), "{outside}");
        }
    }

    #[test]
    fn a_name_is_refused_when_any_of_its_addresses_is_not_loopback() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        assert_eq!(
            refused("localhost", &[at("127.0.0.1:80"), at("[::1]:80")]),
            None
        );
        let mixed = refused("market.test", &[at("127.0.0.1:80"), at("10.0.0.7:80")]);
        assert!(mixed.unwrap().contains("10.0.0.7"));
        assert!(refused("market.test", &[]).unwrap().contains("no address"));
    }

    #[test]
    fn an_address_elsewhere_is_refused_before_it_is_connected_to() {
        for url in [
            "http://203.0.113.9/submissions",
            "http://10.0.0.1:8790/submissions",
            "http://[2001:db8::1]/submissions",
            "http://0.0.0.0:8790/submissions",
        ] {
            let request = Request {
                url: url.to_owned(),
                method: Method::Post,
                ..Request::default()
            };
            let err = fetch_loopback(&request, 1024).unwrap_err();
            assert_eq!(
                err.code,
                ErrorCode::PermissionDenied,
                "{url}: {}",
                err.message
            );
        }
        let file = Request {
            url: "file:///etc/hosts".to_owned(),
            ..Request::default()
        };
        assert_eq!(
            fetch_loopback(&file, 1024).unwrap_err().code,
            ErrorCode::InvalidParams
        );
    }

    #[test]
    fn a_redirect_comes_back_as_it_is() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let served = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = [0u8; 2048];
            let _ = stream.read(&mut seen).unwrap();
            let answer = format!(
                "HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:{port}/elsewhere\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            stream.write_all(answer.as_bytes()).unwrap();
            String::from_utf8_lossy(&seen).into_owned()
        });
        let request = Request {
            url: format!("http://127.0.0.1:{port}/submissions"),
            method: Method::Post,
            body: Some(b"{}".to_vec()),
            ..Request::default()
        };
        let response = fetch_loopback(&request, 1024).unwrap();
        assert_eq!(response.status, 307);
        assert!(served.join().unwrap().starts_with("POST /submissions "));
    }
}
