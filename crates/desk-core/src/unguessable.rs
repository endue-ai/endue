//! Ids that answer the person's questions: a prompt's and an approval's. They carry their sequence
//! number for the log, and 64 random bits, so only the one that was told an id can answer it
//! (ADR 0078, ADR 0190).

use std::time::{SystemTime, UNIX_EPOCH};

/// `<prefix>-<seq>-<16 hex digits>`, the digits from the OS's randomness (or, should the OS give
/// none, from the clock, which still differs from call to call).
pub(crate) fn id(prefix: &str, seq: u64) -> String {
    let mut bits = [0u8; 8];
    if getrandom::fill(&mut bits).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        bits = (nanos as u64 ^ seq.rotate_left(32)).to_le_bytes();
    }
    let hex: String = bits.iter().map(|b| format!("{b:02x}")).collect();
    format!("{prefix}-{seq}-{hex}")
}

#[cfg(test)]
mod tests {
    use super::id;

    #[test]
    fn an_id_keeps_its_prefix_and_number_and_is_new_each_time() {
        let (one, two) = (id("a", 7), id("a", 7));
        assert!(one.starts_with("a-7-"), "{one}");
        assert_eq!(one.len(), "a-7-".len() + 16);
        assert_ne!(one, two);
    }
}
