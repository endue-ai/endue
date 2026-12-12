//! Acceptance test of #1278 (JV-08): the page and the desk seal alike: the RFC 8439 vector, and a
//! request sealed as the page sends it (`desktop/phone/src/vectors.json`, which seal.test.ts reads).

use desk_phone::seal::{Key, Sealed, open, open_with, seal_with};
use serde_json::Value;

const VECTORS: &str = include_str!("../../../desktop/phone/src/vectors.json");

fn hex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap())
        .collect()
}

#[test]
fn the_page_and_the_desk_seal_alike() {
    let vectors: Value = serde_json::from_str(VECTORS).unwrap();

    let rfc = &vectors["rfc8439"];
    let key = Key::from_bytes(hex(rfc["key"].as_str().unwrap()).try_into().unwrap());
    let nonce: [u8; 12] = hex(rfc["nonce"].as_str().unwrap()).try_into().unwrap();
    let aad = hex(rfc["aad"].as_str().unwrap());
    let plain = rfc["plain"].as_str().unwrap().as_bytes();
    let sealed = seal_with(&key, nonce, &aad, plain);
    let wanted = hex(rfc["sealed"].as_str().unwrap());
    let expected = Sealed {
        n: base64_url(&nonce),
        c: base64_url(&wanted),
    };
    assert_eq!(sealed, expected);
    assert_eq!(open_with(&key, &aad, &sealed).unwrap(), plain);

    let request = &vectors["request"];
    let key = Key::from_text(request["key"].as_str().unwrap()).unwrap();
    let aad = request["aad"].as_str().unwrap();
    let sealed: Sealed = serde_json::from_value(request["sealed"].clone()).unwrap();
    let opened = open(&key, aad, &sealed).unwrap();
    assert_eq!(
        String::from_utf8(opened).unwrap(),
        request["plain"].as_str().unwrap()
    );
}

fn base64_url(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}
