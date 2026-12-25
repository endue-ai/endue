//! A line that almost matches (ADR 0696): a slip off a command, a phrase the person taught or one of
//! their shortcut phrases, or a name heard wrong where a name stands, gets one short question with at
//! most two choices ("Seed요, Slack요?"), answered in words. Choices go by sound: the grammar's slip
//! distance within Hangul, or the same consonants (`skeleton`), so "시드" is near Seed and "sid" too.

use crate::Lang;
use crate::grammar::{Context, phrases};
pub(crate) use crate::pick::{Pick, pick};
use crate::route::Learned;
use crate::skeleton::{is_hangul, skeleton};
use crate::soften::soften;
use crate::text::{distance, normalize, same, sounds, squeeze};

/// The most choices a question offers.
pub const MAX_CHOICES: usize = 2;

/// One choice of a question: what it is called, and the line it makes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    /// The name or phrase, as the person reads it.
    pub label: String,
    /// The heard line with the choice in place of what was heard.
    pub line: String,
}

/// A question that waits for the person's answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    /// What was heard and may be meant otherwise: a word, or the whole line.
    pub said: String,
    /// The line it was heard in.
    pub line: String,
    /// One or two choices, the closest first.
    pub choices: Vec<Choice>,
}

/// Korean particles after a name: "시드한테", "틴에게", "뮤즈랑".
const KO_AFTER_NAME: &[&str] = &[
    "한테서",
    "에게서",
    "한테",
    "에게",
    "께서",
    "께",
    "이랑",
    "랑",
];
const KO_HONORIFIC: &[&str] = &["님", "씨"];
/// What may follow a name in a Korean word and stays when the name is put right.
const PARTICLES: &[&str] = &[
    "한테서",
    "에게서",
    "한테",
    "에게",
    "께서",
    "께",
    "이랑",
    "랑",
    "하고",
    "은",
    "는",
    "이",
    "가",
    "을",
    "를",
    "의",
    "도",
    "에",
    "에서",
    "으로",
    "로",
    "와",
    "과",
    "아",
    "야",
    "요",
    "이요",
    "님",
    "씨",
];
/// English words a name follows: "ask Seed", "tell Tin".
const EN_BEFORE_NAME: &[&str] = &[
    "ask", "tell", "call", "text", "email", "message", "ping", "remind", "invite",
];
const EN_NOT_NAMES: &[&str] = &[
    "the", "a", "an", "me", "him", "her", "them", "us", "it", "my", "your", "everyone",
];

/// The question for a line the grammar does not cover: it nearly says a command, or names someone
/// near a known name where a name stands.
pub(crate) fn question(
    text: &str,
    lang: Lang,
    context: &Context,
    learned: &[Learned],
) -> Option<Question> {
    let line = normalize(text);
    if known(&line, context) {
        return None;
    }
    let near = near_command(&line, lang, context, learned);
    if !near.is_empty() {
        let choices = near
            .into_iter()
            .map(|phrase| Choice {
                label: phrase.clone(),
                line: phrase,
            })
            .collect();
        return Some(Question {
            said: text.trim().to_owned(),
            line: text.trim().to_owned(),
            choices,
        });
    }
    name_spots(text, lang).into_iter().find_map(|spot| {
        if known(&normalize(&spot), context) {
            return None;
        }
        let near = near_names(&spot, context);
        (!near.is_empty()).then(|| ask_about(&spot, text, near))
    })
}

/// A question about `said` in `line`, each choice put in its place.
pub(crate) fn ask_about(said: &str, line: &str, labels: Vec<String>) -> Question {
    let choices = labels
        .into_iter()
        .take(MAX_CHOICES)
        .map(|label| Choice {
            line: replaced(line, said, &label),
            label,
        })
        .collect();
    Question {
        said: said.to_owned(),
        line: line.trim().to_owned(),
        choices,
    }
}

/// Whether `word` (normalized) is a name, a part of one or an app's name the person uses as is.
pub(crate) fn known(word: &str, context: &Context) -> bool {
    let word = squeeze(word);
    !word.is_empty() && candidates(context).any(|name| squeeze(&normalize(&name)) == word)
}

/// The names and their parts, then the apps' names, most wanted first.
fn candidates(context: &Context) -> impl Iterator<Item = String> + '_ {
    let parts = context.names.iter().flat_map(|name| {
        let whole = std::iter::once(name.clone());
        let words: Vec<String> = name.split_whitespace().map(str::to_owned).collect();
        let parts = if words.len() > 1 { words } else { Vec::new() };
        whole.chain(parts.into_iter().filter(|p| p.chars().count() >= 2))
    });
    parts.chain(
        context
            .apps
            .iter()
            .flat_map(|app| app.names.iter().cloned()),
    )
}

/// Phrases the line is a slip off: the grammar's own, the taught ones and the person's shortcut
/// phrases, at most two, the closest first. A short line is never a slip.
fn near_command(line: &str, lang: Lang, context: &Context, learned: &[Learned]) -> Vec<String> {
    let mut lines = vec![squeeze(line)];
    if let Some(soft) = soften(line, lang) {
        lines.push(squeeze(&normalize(&soft)));
    }
    let said: Vec<&str> = phrases(lang);
    let all = said
        .iter()
        .map(|p| (*p).to_owned())
        .chain(learned.iter().map(|known| known.phrase.clone()))
        .chain(context.phrases.iter().cloned());
    let mut near: Vec<(usize, String)> = Vec::new();
    for phrase in all {
        let wanted = squeeze(&normalize(&phrase));
        if sounds(&wanted).len() < 4 {
            continue;
        }
        let best = lines
            .iter()
            .filter(|heard| sounds(heard).len() >= 6)
            .map(|heard| (distance(heard, &wanted), sounds(heard).len() / 6))
            .filter(|(far, allowed)| *far > 0 && far <= allowed)
            .map(|(far, _)| far)
            .min();
        if let Some(far) = best
            && !near.iter().any(|(_, p)| same(p, &phrase))
        {
            near.push((far, phrase));
        }
    }
    near.sort_by_key(|(far, _)| *far);
    near.into_iter().take(MAX_CHOICES).map(|(_, p)| p).collect()
}

/// The words of a line that stand where a name does, as said: before a Korean particle for a
/// person, after an English verb that names one, or first in the line before a comma.
pub fn name_spots(text: &str, lang: Lang) -> Vec<String> {
    let mut spots = Vec::new();
    let raw: Vec<&str> = text.split_whitespace().collect();
    if let Some(first) = raw.first()
        && raw.len() > 1
        && first.ends_with([',', '，', '、'])
    {
        spots.push(normalize(first));
    }
    let words: Vec<String> = raw.iter().map(|w| normalize(w)).collect();
    match lang {
        Lang::Ko => {
            for (at, word) in words.iter().enumerate() {
                let Some(stem) = KO_AFTER_NAME.iter().find_map(|p| word.strip_suffix(p)) else {
                    continue;
                };
                let stem = KO_HONORIFIC
                    .iter()
                    .find_map(|h| stem.strip_suffix(h))
                    .unwrap_or(stem);
                // "이서연 씨에게": the name is the word before.
                let spot = match (stem.is_empty(), at.checked_sub(1)) {
                    (false, _) => stem.to_owned(),
                    (true, Some(before)) => words[before].clone(),
                    (true, None) => continue,
                };
                spots.push(spot);
            }
        }
        Lang::En => {
            for pair in words.windows(2) {
                if EN_BEFORE_NAME.contains(&pair[0].as_str())
                    && !EN_NOT_NAMES.contains(&pair[1].as_str())
                {
                    spots.push(pair[1].clone());
                }
            }
        }
        _ => {}
    }
    spots.retain(|spot| spot.chars().count() >= 2 || spot.chars().any(is_hangul));
    spots.dedup();
    spots
}

/// The known names `word` may be a mishearing of, at most two, the closest first.
pub(crate) fn near_names(word: &str, context: &Context) -> Vec<String> {
    let mut near: Vec<(usize, String)> = Vec::new();
    for name in candidates(context) {
        if let Some(far) = how_near(word, &name)
            && !near
                .iter()
                .any(|(_, n)| n.to_lowercase() == name.to_lowercase())
        {
            near.push((far, name));
        }
    }
    near.sort_by_key(|(far, _)| *far);
    near.into_iter().take(MAX_CHOICES).map(|(_, n)| n).collect()
}

/// How near `word` sounds to `name`, when it is near: within the grammar's slip distance in Hangul,
/// or the same consonants (at least two) across scripts or in Latin letters.
pub(crate) fn how_near(word: &str, name: &str) -> Option<usize> {
    let word = squeeze(&normalize(word));
    let name = squeeze(&normalize(name));
    if word.is_empty() || word == name {
        return None;
    }
    let hangul = |s: &str| s.chars().any(is_hangul);
    if hangul(&word) && hangul(&name) {
        let heard = sounds(&word).len();
        let allowed = ((heard + 1) / 3).max(1);
        let far = distance(&word, &name);
        return (heard >= 3 && far <= allowed).then_some(far);
    }
    let (a, b) = (skeleton(&word), skeleton(&name));
    (a.len() >= 2 && a == b).then_some(1)
}

/// `line` with `said` (a word, or the whole line) put as `meant`; a Korean particle after the word
/// stays ("씨드한테" for Seed is "Seed한테").
pub fn replaced(line: &str, said: &str, meant: &str) -> String {
    let want = squeeze(&normalize(said));
    if want.is_empty() {
        return line.trim().to_owned();
    }
    if squeeze(&normalize(line)) == want {
        return meant.to_owned();
    }
    let mut out: Vec<String> = Vec::new();
    for word in line.split_whitespace() {
        let lower = normalize(word);
        let rest = lower
            .strip_prefix(want.as_str())
            .filter(|rest| rest.is_empty() || PARTICLES.contains(rest));
        out.push(match rest {
            Some(rest) => {
                let punct: String = word
                    .chars()
                    .rev()
                    .take_while(|c| !c.is_alphanumeric())
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect();
                format!("{meant}{rest}{punct}")
            }
            None => word.to_owned(),
        });
    }
    out.join(" ")
}

/// `line` with what the person taught put in place, heard → meant, the longest first.
pub fn corrected(line: &str, taught: &[(String, String)]) -> String {
    let mut taught: Vec<&(String, String)> = taught
        .iter()
        .filter(|(heard, meant)| !heard.trim().is_empty() && heard != meant)
        .collect();
    taught.sort_by_key(|(heard, _)| std::cmp::Reverse(heard.chars().count()));
    taught
        .into_iter()
        .fold(line.trim().to_owned(), |line, (heard, meant)| {
            replaced(&line, heard, meant)
        })
}

/// The word of `line` that `meant` was most likely heard as, for "그건 X라고 해".
pub fn closest_word(line: &str, meant: &str, lang: Lang) -> Option<String> {
    let mut words: Vec<String> = name_spots(line, lang);
    for word in line.split_whitespace() {
        let word = normalize(word);
        let stem = KO_AFTER_NAME
            .iter()
            .find_map(|p| word.strip_suffix(p))
            .unwrap_or(&word)
            .to_owned();
        words.push(stem);
    }
    words
        .into_iter()
        .filter(|word| word.chars().count() >= 2)
        .filter_map(|word| how_near(&word, meant).map(|far| (far, word)))
        .min_by_key(|(far, _)| *far)
        .map(|(_, word)| word)
}
