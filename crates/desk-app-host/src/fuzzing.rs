//! What must hold for any bytes as an app's `app.json` (#927). The property tests check it here, and
//! the fuzz target in `fuzz/` as it searches for bytes it does not hold for.

use std::path::{Component, Path};

use desk_bridge::AppKind;

use crate::AppError;
use crate::manifest;

/// The manifest of a logic app and of a connector.
pub fn manifest(bytes: &[u8]) {
    let text = String::from_utf8_lossy(bytes);
    let dir = Path::new("/app");
    for kind in [AppKind::Logic, AppKind::Connector] {
        let read = match manifest::parse(&text, kind) {
            Ok(manifest) => {
                assert_eq!(manifest.kind, kind);
                if let Ok(entry) = manifest::entry(dir, &manifest) {
                    assert!(entry.starts_with(dir));
                    assert!(entry.components().all(|part| part != Component::ParentDir));
                }
                serde_json::to_string(&manifest).expect("JSON")
            }
            Err(AppError::Manifest(why)) => why,
            Err(other) => panic!("{other}"),
        };
        // No larger than the text, but for words of the desk's own, and for a character that is
        // written longer, as six.
        assert!(read.len() <= 6 * text.len() + 256, "{read}");
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, vectors};

    #[test]
    fn any_text_is_read_as_an_app_json() {
        hold(
            &vectors("app/v0/vectors/valid", &["AppManifest"]),
            super::manifest,
        );
    }
}
