//! A pairing (ADR 0645): a new device id and a key that only pairs, the URL that carries them in its
//! fragment, and its QR code. One pairing waits at a time, for five minutes; the first phone that
//! seals a request with that key takes it, and brings the key it will speak with in it.

use std::time::{Duration, SystemTime};

use desk_bridge::{PhonePairing, PhoneQr};
use qrcodegen::{QrCode, QrCodeEcc};

use crate::seal::{Key, random_text};

/// How long a pairing waits for its phone.
pub const PAIRING_WINDOW: Duration = Duration::from_secs(5 * 60);

/// The pairing that waits.
#[derive(Clone, Debug)]
pub struct Pending {
    pub device_id: String,
    pub key: Key,
    pub url: String,
    pub expires: SystemTime,
}

impl Pending {
    /// A new pairing for the page at `base` (`http://<address>:<port>/`), ending `window` after `now`.
    pub fn new(base: &str, now: SystemTime, window: Duration) -> Self {
        let device_id = random_text(8);
        let key = Key::random();
        let url = format!("{base}#{device_id}.{}", key.to_text());
        Self {
            device_id,
            key,
            url,
            expires: now + window,
        }
    }

    pub fn expired(&self, now: SystemTime) -> bool {
        now >= self.expires
    }

    /// The pairing as phone.pair answers it.
    pub fn answer(&self) -> PhonePairing {
        PhonePairing {
            device_id: self.device_id.clone(),
            url: self.url.clone(),
            qr: qr(&self.url),
            expires_at: rfc3339(self.expires),
        }
    }
}

/// The QR code of `text`, error correction medium, as rows of 0 and 1.
pub fn qr(text: &str) -> PhoneQr {
    let code = QrCode::encode_text(text, QrCodeEcc::Medium)
        .or_else(|_| QrCode::encode_text(text, QrCodeEcc::Low));
    let Ok(code) = code else {
        // Longer than a QR code holds: a URL of the desk's never is.
        return PhoneQr {
            size: 21,
            rows: vec!["0".repeat(21); 21],
        };
    };
    let size = code.size();
    let rows = (0..size)
        .map(|y| {
            (0..size)
                .map(|x| if code.get_module(x, y) { '1' } else { '0' })
                .collect()
        })
        .collect();
    PhoneQr {
        size: u64::try_from(size).unwrap_or(21),
        rows,
    }
}

/// A time as RFC 3339, to the second.
pub fn rfc3339(at: SystemTime) -> String {
    let seconds = at
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    jiff::Timestamp::from_second(i64::try_from(seconds).unwrap_or(0))
        .map(|t| t.to_string())
        .unwrap_or_default()
}

/// Milliseconds since the epoch.
pub fn millis(at: SystemTime) -> u64 {
    at.duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}
