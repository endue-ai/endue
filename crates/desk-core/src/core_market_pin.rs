//! The install pin (ADR 0863): app.install with `sha256` takes only the bundle the person reviewed.
//! When the list now names another bundle the install is refused before anything is downloaded,
//! landed, recorded or granted. Without a pin an install takes what the list names now.

use desk_bridge::{BridgeError, ErrorCode, MarketEntry};

use crate::handler::error;

/// Refused with invalid_params when `pinned` is given and `entry` names another bundle.
pub(crate) fn as_reviewed(entry: &MarketEntry, pinned: Option<&str>) -> Result<(), BridgeError> {
    let Some(pinned) = pinned else {
        return Ok(());
    };
    if pinned.eq_ignore_ascii_case(&entry.sha256) {
        return Ok(());
    }
    let why = format!(
        "{} changed since it was reviewed: its list now names the bundle {}, not {pinned}; review it again",
        entry.id, entry.sha256
    );
    Err(error(ErrorCode::InvalidParams, why))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(sha256: &str) -> MarketEntry {
        serde_json::from_value(serde_json::json!({
            "id": "acme.tracker", "kind": "app", "name": "Tracker", "version": "1.0.0",
            "publisher": "Acme", "license": "MIT", "url": "https://market.test/t.desk-app",
            "sha256": sha256, "size": 1
        }))
        .unwrap_or_else(|e| unreachable!("{e}"))
    }

    #[test]
    fn takes_the_reviewed_bundle_or_none_and_refuses_another() {
        let listed = entry(&"a".repeat(64));
        assert!(as_reviewed(&listed, None).is_ok());
        assert!(as_reviewed(&listed, Some(&"a".repeat(64))).is_ok());
        let refused = as_reviewed(&listed, Some(&"b".repeat(64)));
        let refused = refused.err().map(|e| (e.code, e.message));
        let (code, message) = refused.unwrap_or_else(|| unreachable!("another bundle installs"));
        assert_eq!(code, ErrorCode::InvalidParams);
        assert!(
            message.contains("acme.tracker changed since it was reviewed"),
            "{message}"
        );
    }
}
