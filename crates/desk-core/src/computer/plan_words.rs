//! A plan's card in the desk's language (ADR 0885): its steps in words, the plan as one line, and
//! a quit offered as closing an app's windows. The card is read aloud on Eris's talk line, so it
//! says what will happen as the person would.

use desk_computer::screen::WindowAct;

use crate::Language;

/// How many window titles an offer names before it counts the rest.
const TITLES: usize = 3;

/// A step in words: a window act and the window's title, chords, or text typed.
pub(crate) enum Step {
    Window(WindowAct, String),
    Keys(String),
    Text(String),
}

/// Five forms of one phrase, in the order ko, ja, zh, fr, de; English is the template itself.
pub(super) fn pick(language: Option<Language>, en: &str, other: [&'static str; 5]) -> String {
    let [ko, ja, zh, fr, de] = other;
    match language {
        Some(Language::Ko) => ko,
        Some(Language::Ja) => ja,
        Some(Language::Zh) => zh,
        Some(Language::Fr) => fr,
        Some(Language::De) => de,
        Some(Language::En) | None => en,
    }
    .to_owned()
}

impl Step {
    /// The step in the desk's language, its title or chord quoted.
    pub(crate) fn said(&self, language: Option<Language>) -> String {
        let (template, quoted) = match self {
            Step::Window(act, title) => (window_act(language, act), title),
            Step::Keys(keys) => (
                pick(
                    language,
                    "press {}",
                    [
                        "{} 누르기",
                        "{} を押す",
                        "按 {}",
                        "appuyer sur {}",
                        "{} drücken",
                    ],
                ),
                keys,
            ),
            Step::Text(text) => (
                pick(
                    language,
                    "type {}",
                    [
                        "{} 입력",
                        "{} と入力",
                        "输入 {}",
                        "saisir {}",
                        "{} eingeben",
                    ],
                ),
                text,
            ),
        };
        template.replace("{}", &quote(quoted))
    }
}

fn window_act(language: Option<Language>, act: &WindowAct) -> String {
    match act {
        WindowAct::Close => pick(
            language,
            "close {}",
            [
                "{} 창 닫기",
                "{} を閉じる",
                "关闭 {}",
                "fermer {}",
                "{} schließen",
            ],
        ),
        WindowAct::Minimize => pick(
            language,
            "minimise {}",
            [
                "{} 창 내리기",
                "{} をしまう",
                "最小化 {}",
                "réduire {}",
                "{} minimieren",
            ],
        ),
        WindowAct::Restore | WindowAct::Raise => pick(
            language,
            "bring {} to the front",
            [
                "{} 창 앞으로",
                "{} を手前に",
                "把 {} 移到前面",
                "mettre {} au premier plan",
                "{} nach vorn holen",
            ],
        ),
        WindowAct::FullScreen(true) => pick(
            language,
            "make {} full screen",
            [
                "{} 전체 화면",
                "{} をフルスクリーンに",
                "将 {} 设为全屏",
                "mettre {} en plein écran",
                "{} im Vollbild",
            ],
        ),
        WindowAct::FullScreen(false) | WindowAct::Frame(_) => pick(
            language,
            "take {} out of full screen",
            [
                "{} 전체 화면 끝내기",
                "{} のフルスクリーンを終了",
                "退出 {} 的全屏",
                "sortir {} du plein écran",
                "{} aus dem Vollbild holen",
            ],
        ),
    }
}

/// A title or text as the card quotes it, cut to a line.
fn quote(text: &str) -> String {
    let line = text.lines().next().unwrap_or_default().trim();
    let cut: String = line.chars().take(60).collect();
    let more = if cut.chars().count() < line.chars().count() {
        "…"
    } else {
        ""
    };
    format!("“{cut}{more}”")
}

/// The plan's card: how many steps, in which app, and each in words.
pub(crate) fn plan(language: Option<Language>, app: &str, steps: &[String]) -> String {
    let head = pick(
        language,
        "{n} steps in {app}",
        [
            "{app} 앱에서 {n}단계",
            "{app}で{n}ステップ",
            "在 {app} 中执行 {n} 步",
            "{n} étapes dans {app}",
            "{n} Schritte in {app}",
        ],
    );
    let head = head
        .replace("{n}", &steps.len().to_string())
        .replace("{app}", app);
    format!("{head}: {}", steps.join(", "))
}

/// A quit of an app a Mac keeps running, offered as closing its windows: the app, how many, and
/// the first titles.
pub(crate) fn instead(language: Option<Language>, app: &str, titles: &[String]) -> String {
    let line = pick(
        language,
        "{app} can't be quit: a Mac keeps it running. Close its {n} windows instead",
        [
            "{app} 앱은 종료할 수 없어요. 대신 창 {n}개를 닫을게요",
            "{app}は終了できません。代わりにウインドウを{n}個閉じます",
            "{app} 无法退出。改为关闭它的 {n} 个窗口",
            "{app} ne peut pas être quitté. Fermer plutôt ses {n} fenêtres",
            "{app} lässt sich nicht beenden. Stattdessen {n} Fenster schließen",
        ],
    );
    let line = line
        .replace("{n}", &titles.len().to_string())
        .replace("{app}", app);
    let named: Vec<String> = titles.iter().take(TITLES).map(|t| quote(t)).collect();
    let rest = titles.len().saturating_sub(TITLES);
    let more = if rest > 0 {
        format!(", +{rest}")
    } else {
        String::new()
    };
    format!("{line}: {}{more}", named.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_language_counts_and_names() {
        let titles = ["Downloads", "Desktop", "Applications", "Documents"].map(String::from);
        for language in Language::ALL {
            let said = instead(Some(language), "Finder", &titles);
            assert!(said.contains("Finder") && said.contains('4'), "{said}");
            assert!(
                said.contains("“Downloads”") && said.ends_with("+1"),
                "{said}"
            );
            let step = Step::Window(WindowAct::Close, "Downloads".into()).said(Some(language));
            let keys = Step::Keys("cmd+w".into()).said(Some(language));
            let line = plan(Some(language), "Finder", &[step, keys]);
            assert!(line.contains('2') && line.contains("cmd+w"), "{line}");
        }
    }

    #[test]
    fn a_long_title_is_cut_to_a_line() {
        let long = format!("{}\nsecond line", "가".repeat(80));
        let said = Step::Text(long).said(Some(Language::Ko));
        assert_eq!(said.chars().filter(|c| *c == '가').count(), 60);
        assert!(said.contains('…') && !said.contains("second"), "{said}");
    }
}
