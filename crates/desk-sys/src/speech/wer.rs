//! Word errors, for measuring a recogniser against recorded audio (ADR 0492): the edits that turn
//! what was heard into what was said, over the words said. Words are what spaces part, in Korean
//! too (as the Whisper paper counts Fleurs), and characters in Japanese and Chinese. Case and
//! punctuation are not errors.

/// What was said, as the units errors are counted in.
pub fn units(text: &str, lang: &str) -> Vec<String> {
    let clean: String = text
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c.is_whitespace() || c == '\'' {
                c
            } else {
                ' '
            }
        })
        .collect::<String>()
        .to_lowercase();
    if matches!(lang, "ja" | "zh") {
        clean
            .chars()
            .filter(|c| !c.is_whitespace())
            .map(String::from)
            .collect()
    } else {
        clean.split_whitespace().map(str::to_owned).collect()
    }
}

/// Substitutions, insertions and deletions from `said` to `heard`, and how many units were said.
pub fn errors(said: &str, heard: &str, lang: &str) -> (usize, usize) {
    let said = units(said, lang);
    let heard = units(heard, lang);
    let mut row: Vec<usize> = (0..=heard.len()).collect();
    for (i, s) in said.iter().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, h) in heard.iter().enumerate() {
            let next = if s == h {
                diagonal
            } else {
                1 + diagonal.min(row[j]).min(row[j + 1])
            };
            diagonal = row[j + 1];
            row[j + 1] = next;
        }
    }
    (row[heard.len()], said.len())
}

/// Errors over units said, summed over many lines: 0.0 for none said.
pub fn rate(lines: &[(usize, usize)]) -> f64 {
    let (errors, said) = lines
        .iter()
        .fold((0, 0), |(e, s), (errors, said)| (e + errors, s + said));
    if said == 0 {
        0.0
    } else {
        float(errors) / float(said)
    }
}

/// `n` as the float nearest to it, as a cast rounds it: each half of its 64 bits is exact as a
/// float, and the one addition rounds their sum once, to the nearest.
fn float(n: usize) -> f64 {
    let n = u64::try_from(n).unwrap_or(u64::MAX);
    let half = |bits: u64| f64::from(u32::try_from(bits & 0xFFFF_FFFF).unwrap_or(u32::MAX));
    half(n >> 32) * 4_294_967_296.0 + half(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_count_is_the_float_a_cast_gives() {
        // Past 2^53 a float skips whole numbers, and a tie rounds to the even one.
        let past = [32, 53, 54, 63].map(|bits| (1usize << bits) + 1);
        for n in [0, 1, 7, usize::MAX].into_iter().chain(past) {
            assert_eq!(float(n), n as f64, "{n}");
        }
        assert_eq!(rate(&[(1, 4), (2, 4)]), 0.375);
    }
}
