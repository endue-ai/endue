//! Sealing (ADR 0645): every request and answer between a phone and the desk is ChaCha20-Poly1305
//! (RFC 8439) under the phone's own 32-byte key, with a random 96-bit nonce. The page is served over
//! plain HTTP on the local network, where no certificate a phone trusts is possible, so the seal is
//! what keeps what is said private and what is asked the paired phone's. The phone makes its key and
//! hands it over once, sealed with the one in the QR code's URL fragment, which does nothing else. The
//! page seals the same way (`desktop/phone/src/seal.js`).

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ring::aead::{Aad, CHACHA20_POLY1305, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};

/// The bytes of a key.
pub const KEY_LEN: usize = 32;

/// A phone's key.
#[derive(Clone, PartialEq, Eq)]
pub struct Key([u8; KEY_LEN]);

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Key(…)")
    }
}

/// A sealed message as it travels: the nonce and the ciphertext with its tag, unpadded base64url.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sealed {
    pub n: String,
    pub c: String,
}

/// A message that does not open: not sealed with this key, for this purpose, or not whole.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Broken;

impl Key {
    /// A new key from the system's random source.
    pub fn random() -> Self {
        let mut key = [0; KEY_LEN];
        fill(&mut key);
        Self(key)
    }

    pub fn from_bytes(bytes: [u8; KEY_LEN]) -> Self {
        Self(bytes)
    }

    /// A key as the QR code and the device file hold it.
    pub fn from_text(text: &str) -> Option<Self> {
        let bytes = URL_SAFE_NO_PAD.decode(text).ok()?;
        Some(Self(bytes.try_into().ok()?))
    }

    pub fn to_text(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.0)
    }

    fn aead(&self) -> LessSafeKey {
        let unbound = UnboundKey::new(&CHACHA20_POLY1305, &self.0);
        #[expect(clippy::expect_used, reason = "a 32-byte key is always a ChaCha20 key")]
        LessSafeKey::new(unbound.expect("32 bytes"))
    }
}

/// Fill `bytes` from the system's random source.
pub fn fill(bytes: &mut [u8]) {
    #[expect(
        clippy::expect_used,
        reason = "no secure randomness means nothing can be paired"
    )]
    SystemRandom::new()
        .fill(bytes)
        .expect("the system's random source");
}

/// `plain` sealed for `aad` with a fresh random nonce.
pub fn seal(key: &Key, aad: &str, plain: &[u8]) -> Sealed {
    let mut nonce = [0; NONCE_LEN];
    fill(&mut nonce);
    seal_with(key, nonce, aad.as_bytes(), plain)
}

/// `plain` sealed for `aad` with `nonce`: for test vectors only, since a nonce must never repeat.
pub fn seal_with(key: &Key, nonce: [u8; NONCE_LEN], aad: &[u8], plain: &[u8]) -> Sealed {
    let mut sealed = plain.to_vec();
    let once = Nonce::assume_unique_for_key(nonce);
    #[expect(clippy::expect_used, reason = "sealing fails only past 256 GiB")]
    key.aead()
        .seal_in_place_append_tag(once, Aad::from(aad), &mut sealed)
        .expect("a message this size seals");
    Sealed {
        n: URL_SAFE_NO_PAD.encode(nonce),
        c: URL_SAFE_NO_PAD.encode(sealed),
    }
}

/// The plain text of `sealed`, when it was sealed with `key` for `aad` and nothing changed.
pub fn open(key: &Key, aad: &str, sealed: &Sealed) -> Result<Vec<u8>, Broken> {
    open_with(key, aad.as_bytes(), sealed)
}

/// [`open`] for additional data that is not text (test vectors).
pub fn open_with(key: &Key, aad: &[u8], sealed: &Sealed) -> Result<Vec<u8>, Broken> {
    let nonce: [u8; NONCE_LEN] = URL_SAFE_NO_PAD
        .decode(&sealed.n)
        .map_err(|_| Broken)?
        .try_into()
        .map_err(|_| Broken)?;
    let mut text = URL_SAFE_NO_PAD.decode(&sealed.c).map_err(|_| Broken)?;
    let once = Nonce::assume_unique_for_key(nonce);
    let plain = key
        .aead()
        .open_in_place(once, Aad::from(aad), &mut text)
        .map_err(|_| Broken)?;
    Ok(plain.to_vec())
}

/// Unpadded base64url of random bytes: device ids (8 bytes, 11 characters).
pub fn random_text(bytes: usize) -> String {
    let mut out = vec![0; bytes];
    fill(&mut out);
    URL_SAFE_NO_PAD.encode(out)
}

/// The base64 (standard, padded) SHA-256 of `text`, as a Content-Security-Policy hash takes it.
pub fn csp_hash(text: &str) -> String {
    let digest = ring::digest::digest(&ring::digest::SHA256, text.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(digest.as_ref())
}

/// What a request is sealed for: the phone, the method and the path.
pub fn request_aad(device: &str, method: &str, path: &str) -> String {
    format!("phone/{device}/{method} {path}")
}

/// What the answer to that request is sealed for.
pub fn reply_aad(device: &str, path: &str) -> String {
    format!("phone/{device}/reply {path}")
}

/// What each frame of a phone's stream is sealed for.
pub fn event_aad(device: &str) -> String {
    format!("phone/{device}/event")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_message_opens_only_for_its_key_and_purpose() {
        let key = Key::random();
        let sealed = seal(&key, "phone/a/POST /api/say", b"{\"t\":1}");
        assert_eq!(
            open(&key, "phone/a/POST /api/say", &sealed).unwrap(),
            b"{\"t\":1}"
        );
        assert_eq!(open(&key, "phone/a/POST /api/stop", &sealed), Err(Broken));
        assert_eq!(
            open(&Key::random(), "phone/a/POST /api/say", &sealed),
            Err(Broken)
        );
        let mut bent = sealed.clone();
        bent.c
            .replace_range(0..1, if bent.c.starts_with('A') { "B" } else { "A" });
        assert_eq!(open(&key, "phone/a/POST /api/say", &bent), Err(Broken));
    }

    #[test]
    fn a_key_round_trips_as_text() {
        let key = Key::random();
        assert_eq!(key.to_text().len(), 43);
        assert_eq!(Key::from_text(&key.to_text()), Some(key));
        assert_eq!(Key::from_text("short"), None);
        assert_eq!(random_text(8).len(), 11);
    }
}
