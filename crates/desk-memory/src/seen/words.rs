//! The words of a search, and where they are in a moment's text. A query is words, not a syntax:
//! each run of letters and digits is a word, lowercased, with a Korean particle taken off its end
//! (가격은 looks for 가격), and words that only ask (where, saw, 어디, 봤던) left out. A word is
//! found anywhere, inside a longer one too, whatever its case.

/// The most words one search looks for.
pub const MOST: usize = 8;

/// Korean particles taken off the end of a word, longest first. The rest must keep two syllables.
const PARTICLES: &[&str] = &[
    "에서는",
    "에게서",
    "으로는",
    "이랑",
    "에서",
    "에게",
    "으로",
    "까지",
    "부터",
    "보다",
    "처럼",
    "하고",
    "이나",
    "은",
    "는",
    "이",
    "가",
    "을",
    "를",
    "에",
    "의",
    "도",
    "로",
    "와",
    "과",
    "랑",
    "만",
];

/// Words that ask rather than name what was seen, in the desk's six languages.
const ASKING: &[&str] = &[
    "where",
    "what",
    "when",
    "which",
    "was",
    "were",
    "that",
    "this",
    "the",
    "a",
    "an",
    "i",
    "saw",
    "seen",
    "see",
    "earlier",
    "before",
    "find",
    "show",
    "me",
    "it",
    "of",
    "on",
    "in",
    "at",
    "my",
    "어디",
    "어디서",
    "어디였지",
    "어디였더라",
    "언제",
    "아까",
    "그",
    "그거",
    "그때",
    "봤던",
    "봤어",
    "봤지",
    "본",
    "찾아",
    "찾아줘",
    "보여줘",
    "どこ",
    "どこで",
    "さっき",
    "見た",
    "哪里",
    "在哪",
    "刚才",
    "看到",
    "où",
    "quand",
    "vu",
    "le",
    "la",
    "les",
    "wo",
    "wann",
    "gesehen",
    "der",
    "die",
    "das",
];

/// The words `query` looks for, each once, longest first, at most `MOST`. A word of one character
/// counts only when nothing longer is asked.
pub fn terms(query: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    for raw in query.split(|c: char| !c.is_alphanumeric()) {
        if raw.is_empty() {
            continue;
        }
        let lower = raw.to_lowercase();
        if ASKING.contains(&lower.as_str()) {
            continue;
        }
        let word = bare(&lower);
        if !words.contains(&word) {
            words.push(word);
        }
    }
    if words.iter().any(|word| word.chars().count() > 1) {
        words.retain(|word| word.chars().count() > 1);
    }
    words.sort_by_key(|word| std::cmp::Reverse(word.chars().count()));
    words.truncate(MOST);
    words
}

/// `word` without a Korean particle at its end, when what is left is still two syllables.
fn bare(word: &str) -> String {
    let hangul = |c: char| ('\u{ac00}'..='\u{d7a3}').contains(&c);
    if !word.chars().all(hangul) {
        return word.to_owned();
    }
    for particle in PARTICLES {
        if let Some(stem) = word.strip_suffix(*particle)
            && stem.chars().count() >= 2
        {
            return stem.to_owned();
        }
    }
    word.to_owned()
}

/// Where `needle` first is in `haystack`, in bytes of `haystack`, whatever the case.
pub fn find(haystack: &str, needle: &str) -> Option<(usize, usize)> {
    let fold = |c: char| c.to_lowercase().next().unwrap_or(c);
    let wanted: Vec<char> = needle.chars().map(fold).collect();
    if wanted.is_empty() {
        return None;
    }
    let chars: Vec<(usize, char)> = haystack.char_indices().map(|(i, c)| (i, fold(c))).collect();
    let starts = chars.len().checked_sub(wanted.len())?;
    (0..=starts)
        .find(|&at| (0..wanted.len()).all(|k| chars[at + k].1 == wanted[k]))
        .map(|at| {
            let start = chars[at].0;
            let last = at + wanted.len();
            let end = chars.get(last).map_or(haystack.len(), |(i, _)| *i);
            (start, end)
        })
}

/// The words around `start..end` of `text` on one line: at most `before` characters before it and
/// `after` after it, with `…` where the text goes on.
pub fn snippet(text: &str, (start, end): (usize, usize), before: usize, after: usize) -> String {
    let head: String = {
        let left: Vec<char> = text[..start].chars().collect();
        let from = left.len().saturating_sub(before);
        let cut = if from > 0 { "…" } else { "" };
        format!("{cut}{}", left[from..].iter().collect::<String>())
    };
    let tail: String = {
        let right: Vec<char> = text[end..].chars().collect();
        let cut = if right.len() > after { "…" } else { "" };
        format!("{}{cut}", right.iter().take(after).collect::<String>())
    };
    let line = format!("{head}{}{tail}", &text[start..end]);
    line.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_query_is_its_naming_words() {
        assert_eq!(terms("아까 본 맥북 가격은 어디였지?"), ["맥북", "가격"]);
        assert_eq!(terms("Where was that MacBook price"), ["macbook", "price"]);
        // A one-letter word counts only alone.
        assert_eq!(terms("책"), ["책"]);
        assert_eq!(terms("a b 회의"), ["회의"]);
        // Two syllables stay: 회의 is not 회 and 의.
        assert_eq!(terms("회의"), ["회의"]);
    }

    #[test]
    fn a_word_is_found_in_any_case_and_inside_another() {
        let text = "오늘본맥북에어가격은 1,290,000원";
        let (start, end) = find(text, "가격").unwrap();
        assert_eq!(&text[start..end], "가격");
        let (start, end) = find("Buy the MACBOOK now", "macbook").unwrap();
        assert_eq!(&"Buy the MACBOOK now"[start..end], "MACBOOK");
        assert_eq!(find("abc", "abcd"), None);
    }

    #[test]
    fn a_snippet_is_one_cut_line() {
        let text = "one two\nthree four five six";
        let at = find(text, "four").unwrap();
        assert_eq!(snippet(text, at, 6, 4), "…three four fiv…");
    }
}
