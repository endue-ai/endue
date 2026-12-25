//! The HTTPS transport against a local origin on 127.0.0.1 (plain HTTP, allowed only when asked):
//! documents whole, artifacts with progress, a bounded download that stops at its limit, refusals
//! that name the status, and no `http://` unless the desk allows it.

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;

use desk_update::https::{Https, MAX_ARTIFACT};
use desk_update::{Transport, UpdateError};

/// A one-file-per-path origin; answers 404 for anything else. Records each request's head.
fn origin(files: Vec<(&'static str, Vec<u8>)>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let heads = Arc::new(Mutex::new(Vec::new()));
    let seen = heads.clone();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut head = String::new();
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                head.push_str(&line);
            }
            seen.lock().unwrap().push(head.clone());
            let path = head.split_whitespace().nth(1).unwrap_or("/").to_owned();
            let mut stream = stream;
            match files.iter().find(|(p, _)| *p == path) {
                // Under /stream/ the body comes without its length, so only reading it tells.
                Some((_, body)) if path.starts_with("/stream/") => {
                    let _ = write!(stream, "HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n");
                    let _ = stream.write_all(body);
                }
                Some((_, body)) => {
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(body);
                }
                None => {
                    let _ = write!(
                        stream,
                        "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
                    );
                }
            }
        }
    });
    (base, heads)
}

#[test]
fn reads_a_document_whole_and_names_no_one() {
    let (base, heads) = origin(vec![(
        "/desk/channels/stable/index.json",
        b"{\"serial\":1}".to_vec(),
    )]);
    let https = Https::new(true);
    let body = https
        .get(&format!("{base}/desk/channels/stable/index.json"))
        .unwrap();
    assert_eq!(body, b"{\"serial\":1}");
    let head = heads.lock().unwrap()[0].to_ascii_lowercase();
    assert!(head.lines().any(|line| line == "user-agent: endue"));
    assert!(!head.contains("cookie"), "{head}");
}

#[test]
fn downloads_an_artifact_reporting_progress() {
    let artifact: Vec<u8> = (0..1_000_000u32).map(|n| (n % 251) as u8).collect();
    let (base, _) = origin(vec![(
        "/desk/releases/0.2.0/desk.AppImage",
        artifact.clone(),
    )]);
    let mut seen = Vec::new();
    let bytes = Https::new(true)
        .download(
            &format!("{base}/desk/releases/0.2.0/desk.AppImage"),
            &mut |received, total| {
                seen.push((received, total));
            },
        )
        .unwrap();
    assert_eq!(bytes, artifact);
    assert!(seen.len() >= 2, "{seen:?}");
    assert!(seen.windows(2).all(|w| w[0].0 < w[1].0));
    assert_eq!(seen.last(), Some(&(1_000_000, Some(1_000_000))));
}

#[test]
fn a_missing_file_names_its_status() {
    let (base, _) = origin(vec![]);
    let missing = Https::new(true)
        .get(&format!("{base}/desk/channels/beta/index.json"))
        .unwrap_err()
        .to_string();
    assert!(missing.ends_with("answered 404"), "{missing}");
}

#[test]
fn plain_http_needs_the_desk_to_allow_it() {
    let (base, heads) = origin(vec![("/x", b"x".to_vec())]);
    assert!(Https::new(false).get(&format!("{base}/x")).is_err());
    assert!(heads.lock().unwrap().is_empty(), "nothing was sent");
}

#[test]
fn the_https_transport_stops_a_download_at_the_limit() {
    let body: Vec<u8> = (0..300_000u32)
        .map(|n| u8::try_from(n % 241).unwrap())
        .collect();
    let (base, _) = origin(vec![
        ("/sized/app.desk-app", body.clone()),
        ("/stream/app.desk-app", body.clone()),
    ]);
    let https = Https::new(true);
    let size = u64::try_from(body.len()).unwrap();
    for path in ["/sized/app.desk-app", "/stream/app.desk-app"] {
        let url = format!("{base}{path}");
        for limit in [1_000, size - 1] {
            let mut most = 0;
            let refused = https.download_at_most(&url, limit, &mut |received, _| {
                most = most.max(received);
            });
            let why = refused.unwrap_err();
            assert!(matches!(why, UpdateError::Digest(_)), "{path}: {why:?}");
            assert!(why.to_string().contains(&url), "{why}");
            assert!(most <= limit, "{path}: {most} bytes held past {limit}");
        }
        for limit in [size, size + 1] {
            let whole = https.download_at_most(&url, limit, &mut |_, _| {});
            assert_eq!(whole.unwrap(), body, "{path} within {limit}");
        }
        // A plain download keeps the artifact limit, far past this body.
        assert_eq!(https.download(&url, &mut |_, _| {}).unwrap(), body);
    }
    assert_eq!(MAX_ARTIFACT, 1024 * 1024 * 1024);
}
