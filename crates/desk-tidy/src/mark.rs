//! A mark of all that models are asked and examined with: an exam that was passed under another mark was
//! another exam.

use crate::{exam, holds, learn, meet};

pub fn mark() -> String {
    let asked = learn::ASKED.into_iter();
    of(asked.chain([holds::SYSTEM, meet::SYSTEM, exam::LINES, exam::NOTES]))
}

/// The 64 bits of FNV-1a over the texts, each with its end.
fn of<'a>(texts: impl Iterator<Item = &'a str>) -> String {
    let bytes = texts.flat_map(|text| text.bytes().chain([0]));
    let mark = bytes.fold(0xcbf2_9ce4_8422_2325_u64, |mark, byte| {
        (mark ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{mark:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_text_has_another_mark() {
        assert_eq!(mark(), mark());
        // Of "a" with its end: the numbers of FNV-1a are the same on every computer.
        assert_eq!(of(["a"].into_iter()), "089be207b544f1e4");
        let marks = [
            vec!["ab", "c"],
            vec!["a", "bc"],
            vec!["abc"],
            vec!["ab", "c", ""],
        ];
        let mut marks: Vec<String> = marks.iter().map(|of_| of(of_.iter().copied())).collect();
        marks.sort_unstable();
        marks.dedup();
        assert_eq!(marks.len(), 4);
    }
}
