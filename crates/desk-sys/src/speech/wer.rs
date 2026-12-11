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
        errors as f64 / said as f64
    }
}
