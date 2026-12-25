//! What a control or an app said by name may be called (ADR 0900, ADR 0984): people say "저장 버튼을"
//! and "the Save button" for what reads "저장" and "Save", "크롬 앱" for Chrome. The name as said is
//! always looked for first.

use crate::Lang;
use crate::text::{glued, without_end, without_start};

/// Words a language puts before a name and after it, none of them the control's.
struct Around {
    before: &'static [&'static str],
    after: &'static [&'static str],
}

fn around(lang: Lang) -> Around {
    let (before, after): (&[_], &[_]) = match lang {
        Lang::Ko => (&[], &["을", "를", "버튼", "아이콘", "링크", "파일", "폴더"]),
        Lang::En => (&["the"], &["button", "icon", "link", "file", "folder"]),
        Lang::Ja => (
            &[],
            &[
                "ボタン",
                "アイコン",
                "リンク",
                "ファイル",
                "フォルダ",
                "フォルダー",
                "の",
            ],
        ),
        Lang::Zh => (&[], &["按钮", "图标", "链接", "文件", "文件夹"]),
        Lang::Fr => (
            &[
                "le", "la", "les", "bouton", "icône", "lien", "fichier", "dossier",
            ],
            &[],
        ),
        Lang::De => (
            &[
                "den",
                "die",
                "das",
                "dem",
                "der",
                "knopf",
                "taste",
                "schaltfläche",
                "symbol",
                "link",
                "datei",
                "ordner",
            ],
            &[
                "knopf",
                "taste",
                "schaltfläche",
                "symbol",
                "link",
                "datei",
                "ordner",
            ],
        ),
    };
    Around { before, after }
}

/// Words a language puts around an app's name.
struct AroundApp {
    /// What says that an app is meant, on either side of the name.
    app: &'static [&'static str],
    /// Articles before it: a thing has one too ("the photos").
    article: &'static [&'static str],
    /// Words that only join it to the line, before it and after it.
    before: &'static [&'static str],
    after: &'static [&'static str],
}

fn around_app(lang: Lang) -> AroundApp {
    let (app, article, before, after): (&[_], &[_], &[_], &[_]) = match lang {
        Lang::Ko => (
            &[
                "앱",
                "어플",
                "어플리케이션",
                "애플리케이션",
                "프로그램",
                "브라우저",
            ],
            &[],
            &[],
            &["을", "를"],
        ),
        Lang::En => (
            &["app", "application", "program", "browser"],
            &["the"],
            &["up"],
            &["up"],
        ),
        Lang::Ja => (
            &["アプリ", "アプリケーション", "ブラウザ", "ブラウザー"],
            &[],
            &[],
            &["の"],
        ),
        Lang::Zh => (
            &["app", "应用", "应用程序", "软件", "程序", "浏览器"],
            &[],
            &["一下"],
            &["的"],
        ),
        Lang::Fr => (
            &["app", "appli", "application", "logiciel", "navigateur"],
            &["l", "le", "la", "les"],
            &["moi"],
            &[],
        ),
        Lang::De => (
            &["app", "anwendung", "programm", "browser"],
            &["den", "die", "das"],
            &["mir"],
            &[],
        ),
    };
    AroundApp {
        app,
        article,
        before,
        after,
    }
}

/// What was said of an app.
pub(crate) struct AppCalled {
    /// The names to look for: as said, then with one more word around it gone each time.
    pub names: Vec<String>,
    /// It was called an app.
    pub app: bool,
    /// It had an article.
    pub article: bool,
}

pub(crate) fn app_called(name: &str, lang: Lang) -> AppCalled {
    let words = around_app(lang);
    let before = [words.app, words.article, words.before].concat();
    let after = [words.app, words.after].concat();
    let (names, gone) = bared(name, lang, &before, &after);
    let any = |of: &[&str]| gone.iter().any(|word| of.contains(word));
    AppCalled {
        names,
        app: any(words.app),
        article: any(words.article),
    }
}

/// The names to look for when `name` was said of a control: as said, then with one more word around
/// it gone each time.
pub fn called(name: &str, lang: Lang) -> Vec<String> {
    let words = around(lang);
    bared(name, lang, words.before, words.after).0
}

/// `name` as said, then with one more of the words `before` or `after` it gone each time, and the
/// words that went.
pub(crate) fn bared<'a>(
    name: &str,
    lang: Lang,
    before: &[&'a str],
    after: &[&'a str],
) -> (Vec<String>, Vec<&'a str>) {
    let glued = glued(lang);
    let mut rest = name.trim();
    let (mut names, mut gone) = (vec![rest.to_owned()], Vec::new());
    loop {
        let starts = before.iter().map(|w| (without_start(rest, w, glued), *w));
        let ends = after.iter().map(|w| (without_end(rest, w, glued), *w));
        // The longest word first: "フォルダー" before "フォルダ".
        let less = (starts.chain(ends)).filter_map(|(left, word)| Some((left?, word)));
        let less = less.filter(|(left, _)| !left.is_empty());
        let Some((left, word)) = less.min_by_key(|(left, _)| left.len()) else {
            return (names, gone);
        };
        rest = left;
        names.push(rest.to_owned());
        gone.push(word);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_words_around_a_name_come_off_one_at_a_time() {
        for (lang, said, names) in [
            (
                Lang::Ko,
                "저장 버튼을",
                &["저장 버튼을", "저장 버튼", "저장"][..],
            ),
            (Lang::Ko, "보고서를", &["보고서를", "보고서"]),
            (
                Lang::En,
                "the Save button",
                &["the Save button", "the Save", "Save"],
            ),
            (Lang::Ja, "保存ボタン", &["保存ボタン", "保存"]),
            (
                Lang::Ja,
                "写真のフォルダー",
                &["写真のフォルダー", "写真の", "写真"],
            ),
            (Lang::Zh, "保存按钮", &["保存按钮", "保存"]),
            (
                Lang::Fr,
                "le bouton Enregistrer",
                &["le bouton Enregistrer", "bouton Enregistrer", "Enregistrer"],
            ),
            (
                Lang::De,
                "den Ordner Fotos",
                &["den Ordner Fotos", "Ordner Fotos", "Fotos"],
            ),
        ] {
            assert_eq!(called(said, lang), names, "{lang:?}: {said}");
        }
    }

    #[test]
    fn a_name_that_is_only_such_a_word_stays() {
        assert_eq!(called("버튼", Lang::Ko), ["버튼"]);
        assert_eq!(called("button", Lang::En), ["button"]);
        assert_eq!(called("Theme", Lang::En), ["Theme"]);
        assert_eq!(called("", Lang::En), [""]);
    }
}
