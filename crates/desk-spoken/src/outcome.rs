//! What the person sees after a line: one short line and a mark. Steps, paths and reasons stay
//! out of it; the result is what matters to someone who cannot reach for the screen.

use crate::Lang;

/// How a heard line ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// It ran.
    Done,
    /// It went to Eris, who is on it.
    WithEris,
    /// What it named is not there.
    NotFound(String),
    /// It could not be done.
    Failed,
    /// It waits for a spoken yes.
    AskedYes,
    /// It waits for this number, said aloud.
    AskedCode(u32),
    /// It almost said one of these (one or two): which, asked back (ADR 0660).
    Which(Vec<String>),
    /// What was heard wrong (if any word was) is this from now on.
    Noted(Option<String>, String),
}

/// The mark beside the line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mark {
    /// Done.
    Done,
    /// Eris is at work.
    Working,
    /// It needs the person.
    Asking,
    /// It did not happen.
    Problem,
}

/// One line and its mark.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    /// The line, a sentence at most.
    pub line: String,
    /// Its mark.
    pub mark: Mark,
}

/// What to show for `heard` once it ended as `outcome`.
pub fn shown(heard: &str, outcome: &Outcome, lang: Lang) -> Shown {
    let heard = heard.trim();
    let line = match outcome {
        Outcome::Done | Outcome::WithEris => format!("“{heard}”"),
        Outcome::NotFound(what) => match lang {
            Lang::Ko => format!("찾지 못했어요: {what}"),
            Lang::En => format!("Couldn't find {what}."),
            Lang::Ja => format!("見つかりませんでした：{what}"),
            Lang::Zh => format!("找不到：{what}"),
            Lang::Fr => format!("Introuvable\u{a0}: {what}"),
            Lang::De => format!("Nicht gefunden: {what}"),
        },
        Outcome::Failed => match lang {
            Lang::Ko => "하지 못했어요. 다시 말해 주세요.",
            Lang::En => "That didn't work. Say it again.",
            Lang::Ja => "できませんでした。もう一度言ってください。",
            Lang::Zh => "没能完成。请再说一遍。",
            Lang::Fr => "Ça n’a pas marché. Redites-le.",
            Lang::De => "Das hat nicht geklappt. Bitte noch einmal.",
        }
        .to_owned(),
        Outcome::AskedYes => match lang {
            Lang::Ko => format!("“{heard}” 할까요? “응” 또는 “취소”"),
            Lang::En => format!("“{heard}”? Say “yes” or “cancel”."),
            Lang::Ja => format!("「{heard}」をしますか？「はい」か「キャンセル」"),
            Lang::Zh => format!("要“{heard}”吗？请说“好”或“取消”。"),
            Lang::Fr => format!(
                "«\u{a0}{heard}\u{a0}»\u{a0}? Dites «\u{a0}oui\u{a0}» ou «\u{a0}annuler\u{a0}»."
            ),
            Lang::De => format!("„{heard}“? Sagen Sie „ja“ oder „abbrechen“."),
        },
        Outcome::AskedCode(code) => match lang {
            Lang::Ko => format!("“{heard} {code}”라고 말해 주세요."),
            Lang::En => format!("Say “{heard} {code}”."),
            Lang::Ja => format!("「{heard} {code}」と言ってください。"),
            Lang::Zh => format!("请说“{heard} {code}”。"),
            Lang::Fr => format!("Dites «\u{a0}{heard} {code}\u{a0}»."),
            Lang::De => format!("Sagen Sie „{heard} {code}“."),
        },
        Outcome::Which(choices) => which(choices, lang),
        Outcome::Noted(heard, meant) => {
            let what = match heard {
                Some(heard) => format!("{heard} → {meant}"),
                None => meant.clone(),
            };
            match lang {
                Lang::Ko => format!("기억할게요: {what}"),
                Lang::En => format!("Got it: {what}"),
                Lang::Ja => format!("覚えました：{what}"),
                Lang::Zh => format!("记住了：{what}"),
                Lang::Fr => format!("Noté\u{a0}: {what}"),
                Lang::De => format!("Gemerkt: {what}"),
            }
        }
    };
    let mark = match outcome {
        Outcome::Done | Outcome::Noted(..) => Mark::Done,
        Outcome::WithEris => Mark::Working,
        Outcome::NotFound(_) | Outcome::Failed => Mark::Problem,
        Outcome::AskedYes | Outcome::AskedCode(_) | Outcome::Which(_) => Mark::Asking,
    };
    Shown { line, mark }
}

/// The question back: "Seed요, Slack요?", one choice or two.
fn which(choices: &[String], lang: Lang) -> String {
    match (lang, choices) {
        (Lang::Ko, [a, b, ..]) => format!("{a}요, {b}요?"),
        (Lang::En, [a, b, ..]) => format!("{a} or {b}?"),
        (Lang::Ja, [a, b, ..]) => format!("{a}ですか、{b}ですか？"),
        (Lang::Zh, [a, b, ..]) => format!("是{a}还是{b}？"),
        (Lang::Fr, [a, b, ..]) => format!("{a} ou {b}\u{a0}?"),
        (Lang::De, [a, b, ..]) => format!("{a} oder {b}?"),
        (Lang::Ko, [a]) => format!("{a}요?"),
        (Lang::Ja, [a]) => format!("{a}ですか？"),
        (Lang::Zh, [a]) => format!("是{a}吗？"),
        (Lang::Fr, [a]) => format!("{a}\u{a0}?"),
        (_, [a]) => format!("{a}?"),
        (_, []) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_done_line_is_only_what_was_heard() {
        let shown = shown(" 슬랙 열어 ", &Outcome::Done, Lang::Ko);
        assert_eq!(
            shown,
            Shown {
                line: "“슬랙 열어”".into(),
                mark: Mark::Done
            }
        );
    }

    #[test]
    fn every_outcome_is_one_line() {
        let outcomes = [
            Outcome::Done,
            Outcome::WithEris,
            Outcome::NotFound("Stack".into()),
            Outcome::Failed,
            Outcome::AskedYes,
            Outcome::AskedCode(47),
            Outcome::Which(vec!["Seed".into(), "Slack".into()]),
            Outcome::Noted(Some("씨드".into()), "Seed".into()),
        ];
        for lang in Lang::ALL {
            for outcome in &outcomes {
                let line = shown("send", outcome, lang).line;
                assert!(!line.contains('\n') && line.chars().count() <= 60, "{line}");
            }
        }
        assert_eq!(
            shown("보내", &Outcome::AskedCode(47), Lang::Ko).line,
            "“보내 47”라고 말해 주세요."
        );
        assert_eq!(
            shown("送信", &Outcome::AskedCode(47), Lang::Ja).line,
            "「送信 47」と言ってください。"
        );
    }
}
