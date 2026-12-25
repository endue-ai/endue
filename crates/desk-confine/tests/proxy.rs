//! The proxy a confined process reaches the network through (ADR 0505).

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use desk_confine::proxy::{Proxy, TURNED_AWAY};
use desk_confine::{HostCheck, OnRefusal, Refusal};

/// A local server that answers every connection with one line and closes.
fn server() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
        }
    });
    port
}

fn proxy(allowed: &'static [&'static str]) -> (Proxy, Arc<Mutex<Vec<Refusal>>>) {
    let refused = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&refused);
    let check: HostCheck = Arc::new(move |host, _| allowed.contains(&host));
    let on: OnRefusal = Arc::new(move |r| seen.lock().unwrap().push(r));
    (Proxy::start(check, on).unwrap(), refused)
}

/// Send `request` and read what comes until the far side closes.
fn ask(proxy: &Proxy, request: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", proxy.port())).unwrap();
    let most = Some(Duration::from_secs(20));
    stream.set_read_timeout(most).unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).unwrap();
    String::from_utf8_lossy(&answer).into_owned()
}

#[test]
fn refuses_a_host_outside_the_grants_and_reports_it() {
    let (proxy, refused) = proxy(&["127.0.0.1"]);
    let answer = ask(
        &proxy,
        "CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n",
    );
    assert!(answer.starts_with("HTTP/1.1 403"), "{answer}");
    let answer = ask(
        &proxy,
        "GET http://Example.com/x HTTP/1.1\r\nHost: example.com\r\n\r\n",
    );
    assert!(answer.starts_with("HTTP/1.1 403"), "{answer}");
    let refused = refused.lock().unwrap().clone();
    assert_eq!(
        refused,
        [
            Refusal::Connect {
                host: "example.com".to_owned(),
                port: 443
            },
            Refusal::Connect {
                host: "example.com".to_owned(),
                port: 80
            },
        ]
    );
}

#[test]
fn tunnels_a_granted_host() {
    let port = server();
    let (proxy, refused) = proxy(&["127.0.0.1"]);
    let mut stream = TcpStream::connect(("127.0.0.1", proxy.port())).unwrap();
    write!(stream, "CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\n").unwrap();
    let mut buf = [0u8; 39];
    stream.read_exact(&mut buf).unwrap();
    assert_eq!(&buf, b"HTTP/1.1 200 Connection Established\r\n\r\n");
    stream.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
    let mut rest = String::new();
    stream.read_to_string(&mut rest).unwrap();
    assert!(rest.ends_with("hello"), "{rest}");
    let answer = ask(
        &proxy,
        &format!("GET http://127.0.0.1:{port}/ HTTP/1.1\r\nHost: x\r\n\r\n"),
    );
    assert!(answer.ends_with("hello"), "{answer}");
    assert!(refused.lock().unwrap().is_empty());
}

/// A name every system's resolver reads as this computer's own address, with no network.
const HERE: &str = "127.1";

#[test]
fn a_granted_name_that_leads_here_reaches_nothing_here() {
    let port = server();
    let (proxy, refused) = proxy(&[HERE]);
    for request in [
        format!("CONNECT {HERE}:{port} HTTP/1.1\r\n\r\n"),
        format!("GET http://{HERE}:{port}/ HTTP/1.1\r\nHost: x\r\n\r\n"),
    ] {
        let answer = ask(&proxy, &request);
        assert!(answer.starts_with("HTTP/1.1 403"), "{answer}");
        let why =
            format!("{TURNED_AWAY}: {HERE} leads to 127.0.0.1, an address of this computer's own");
        assert!(answer.contains(&why), "{answer}");
    }
    // What is told is the address, which is what a grant would have to name.
    let home = Refusal::Connect {
        host: "127.0.0.1".to_owned(),
        port,
    };
    assert_eq!(*refused.lock().unwrap(), [home.clone(), home]);
}

#[test]
fn a_name_that_leads_here_goes_where_the_address_is_granted_too() {
    let port = server();
    for (granted, host) in [
        (&[HERE, "127.0.0.1"][..], HERE),
        (&["localhost"][..], "localhost"),
    ] {
        let (proxy, refused) = proxy(granted);
        let answer = ask(
            &proxy,
            &format!("GET http://{host}:{port}/ HTTP/1.1\r\nHost: x\r\n\r\n"),
        );
        assert!(answer.ends_with("hello"), "{host}: {answer}");
        assert!(refused.lock().unwrap().is_empty(), "{host}");
    }
}

/// No name: a part of one is at most 63 letters, so nothing is asked of the network for it.
const NOWHERE: &str =
    "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.invalid";

#[test]
fn a_name_that_leads_nowhere_is_no_refusal() {
    let (proxy, refused) = proxy(&[NOWHERE]);
    let answer = ask(&proxy, &format!("CONNECT {NOWHERE}:443 HTTP/1.1\r\n\r\n"));
    assert!(answer.starts_with("HTTP/1.1 502"), "{answer}");
    assert!(refused.lock().unwrap().is_empty());
}
