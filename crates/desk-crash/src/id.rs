//! The ids of a report and of an install (ADR 0826): 32 lowercase hex digits. Without a random
//! crate: two SipHash outputs under the keys the OS's randomness gave this process
//! (`RandomState`), over the time, the process and a count, so no two calls answer the same.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// A new id no other report or install shares.
pub fn random() -> String {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let half = |salt: u64| {
        let mut hasher = RandomState::new().build_hasher();
        hasher.write_u128(nanos);
        hasher.write_u32(std::process::id());
        hasher.write_u64(count);
        hasher.write_u64(salt);
        hasher.finish()
    };
    format!("{:016x}{:016x}", half(0), half(1))
}

/// The id of a report written before reports had one: the same for the same install and file in
/// every version of the desk (two FNV-1a hashes), so a report sent again is stored once.
pub fn derived(install: &str, name: &str) -> String {
    let fnv = |offset: u64| {
        let mut hash = offset;
        for byte in install.bytes().chain([0]).chain(name.bytes()) {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        hash
    };
    format!(
        "{:016x}{:016x}",
        fnv(0xcbf2_9ce4_8422_2325),
        fnv(0x6c62_272e_07bb_0142)
    )
}

/// Whether `text` is an id as these write it.
pub fn is_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn random_ids_are_hex_and_never_repeat() {
        let ids: std::collections::BTreeSet<String> = (0..1000).map(|_| random()).collect();
        assert_eq!(ids.len(), 1000);
        assert!(ids.iter().all(|id| is_id(id)), "{ids:?}");
    }

    #[test]
    fn a_derived_id_is_the_same_for_the_same_install_and_file() {
        let one = derived(
            "0123456789abcdef0123456789abcdef",
            "20261219T080849379Z.json",
        );
        assert!(is_id(&one));
        assert_eq!(
            one,
            derived(
                "0123456789abcdef0123456789abcdef",
                "20261219T080849379Z.json"
            )
        );
        assert_ne!(
            one,
            derived(
                "0123456789abcdef0123456789abcdef",
                "20261219T080849379Z-1.json"
            )
        );
        assert_ne!(
            one,
            derived("f".repeat(32).as_str(), "20261219T080849379Z.json")
        );
        assert!(!is_id("not an id"));
        assert!(!is_id(&"A".repeat(32)));
    }
}
