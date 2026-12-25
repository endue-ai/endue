//! Where a line may be cut in two in Japanese and Chinese, whose words run together: "閉じて",
//! "Slackと", "それから", "然后", "和". A place is anywhere such words stand, so that many a line has some
//! that part nothing.

use super::cuts::{Cut, ends_a_part, joins};
use crate::Lang;

/// How the words before a place in a Japanese line join what follows it.
enum Joint {
    /// They ask for something: "閉じて".
    Request,
    /// They are a name with a particle of so many bytes: "Slackと".
    Name(usize),
}

fn japanese(before: &str, after: &str) -> Option<Joint> {
    // "開いてください" goes on, and "もっと" is a word.
    let on = [
        "くだ", "下さ", "くれ", "もら", "いる", "いた", "お", "み", "も", "は", "い", "し",
    ];
    let asks = ["て", "んで", "いで"]
        .iter()
        .any(|end| before.ends_with(end));
    if asks {
        return (!on.iter().any(|on| after.starts_with(on))).then_some(Joint::Request);
    }
    let name = before.strip_suffix(['と', 'や'])?;
    let named = !name.is_empty() && !name.ends_with('っ');
    named.then_some(Joint::Name(before.len() - name.len()))
}

/// The places in a line whose words run together: at the words that join, after what ends a part, and
/// in Japanese after a verb or a name that joins by how it ends.
pub(super) fn cuts(line: &str, lang: Lang) -> Vec<Cut> {
    let mut found = Vec::new();
    let mut from = 0;
    for (at, _) in line.char_indices().skip(1) {
        if at < from {
            continue;
        }
        let (before, after) = line.split_at(at);
        let joint = (lang == Lang::Ja)
            .then(|| japanese(before, after))
            .flatten();
        let after = match joint {
            // "閉じてから".
            Some(Joint::Request) => after.strip_prefix("から").unwrap_or(after),
            _ => after,
        };
        let rest = past(after, joins(lang));
        // A space alone parts nothing.
        let joined = !after[..after.len() - rest.len()].trim().is_empty();
        if rest.is_empty() || (joint.is_none() && !joined) {
            continue;
        }
        from = line.len() - rest.len();
        let mut cut = Cut::plain(before.trim_end().len(), from);
        match joint {
            Some(Joint::Request) => cut.name = None,
            Some(Joint::Name(particle)) => {
                cut.name = Some(cut.before - particle);
                cut.asks.clear();
            }
            None => {}
        }
        found.push(cut);
    }
    found
}

/// What is left of `rest` after the spaces, the punctuation and the words that join at its beginning.
fn past<'a>(rest: &'a str, joins: &[&str]) -> &'a str {
    let less = rest.trim_start_matches(|c: char| c.is_whitespace() || ends_a_part(c));
    let mut joins_it = joins.iter();
    match joins_it.find_map(|word| less.strip_prefix(word)) {
        Some(less) => past(less, joins),
        None => less,
    }
}
