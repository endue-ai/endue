//! What must hold for any bytes this crate reads from outside (#927). The property tests check it
//! here, and the fuzz targets in `fuzz/` as they search for bytes it does not hold for.

use serde::Serialize;

use crate::manifest;

/// A channel's index and a build's release manifest.
pub fn manifest(bytes: &[u8]) {
    if let Ok(index) = manifest::index(bytes) {
        assert_no_larger(&index, bytes);
        for listed in &index.releases {
            assert!(manifest::rollout(listed) <= 100);
        }
    }
    if let Ok(release) = manifest::release(bytes) {
        assert_no_larger(&release, bytes);
        for platform in release.platforms.values() {
            let name = manifest::file_name(&platform.url);
            assert!(!name.starts_with('.') && !name.contains(['/', '\\']));
        }
    }
}

/// What was read holds no more than what it was read from: a character may be written longer, as six.
fn assert_no_larger(read: &impl Serialize, bytes: &[u8]) {
    let written = serde_json::to_vec(read).expect("JSON");
    assert!(written.len() <= 6 * bytes.len());
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, vectors};

    #[test]
    fn any_bytes_are_read_as_an_index_and_a_release() {
        let written = vectors(
            "update/v0/vectors/valid",
            &["ReleaseIndex", "ReleaseManifest"],
        );
        hold(&written, super::manifest);
    }
}
