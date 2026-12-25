//! Which app a line says it is in: "크롬에서 로그인 눌러", "open a new tab in Chrome" (ADR 0977, ADR
//! 0985). Its words come off the line and what is asked there is left.

use crate::text::{glued, normalize, squeeze, without_end, without_start};
use crate::{App, AppRef, Context, Lang};

/// How a language says it before the rest of the line, and after it: the app at `{}`, a `|` between
/// two ways.
fn said(lang: Lang) -> [&'static str; 2] {
    match lang {
        Lang::Ko => ["{}에서|{} 앱에서|{} 창에서|{}의|{} 창의|{}에 있는", ""],
        Lang::En => ["in {}|on {}", "in {}|on {}"],
        Lang::Ja => ["{}で|{}の", ""],
        Lang::Zh => ["在{}里|在{}中|在{}上|{}里的|{}中的|{}上的|{}的", ""],
        Lang::Fr => ["dans {}|sur {}", "dans {}|sur {}"],
        Lang::De => ["in {}", "in {}"],
    }
}

/// Each of the ways in `said`.
pub(crate) fn ways(said: &'static str) -> impl Iterator<Item = &'static str> {
    said.split('|').filter(|way| !way.is_empty())
}

/// Each app of `context` under each of its names that stands in `text`, put into each of `patterns`; the
/// longest first.
fn told<'a>(patterns: &'static str, text: &str, context: &'a Context) -> Vec<(String, &'a App)> {
    let mut all: Vec<(String, &App)> = Vec::new();
    if patterns.is_empty() {
        return all;
    }
    let text = squeeze(&normalize(text));
    for app in &context.apps {
        for name in app.names.iter().map(|name| normalize(name)) {
            if !name.is_empty() && text.contains(&squeeze(&name)) {
                all.extend(ways(patterns).map(|p| (p.replace("{}", &name), app)));
            }
        }
    }
    all.sort_by_key(|(said, _)| std::cmp::Reverse(said.chars().count()));
    all
}

/// `app` by the first of its names, or by its id where it has none.
pub(crate) fn app_ref(app: &App) -> AppRef {
    AppRef {
        bundle: app.bundle.clone(),
        name: app.names.first().unwrap_or(&app.bundle).clone(),
    }
}

/// The app `text` begins with, and what follows it.
pub(crate) fn led<'a>(text: &'a str, lang: Lang, context: &Context) -> Option<(AppRef, &'a str)> {
    let [lead, _] = said(lang);
    told(lead, text, context).iter().find_map(|(said, app)| {
        let rest = without_start(text, said, glued(lang))?;
        (!normalize(rest).is_empty()).then(|| (app_ref(app), rest))
    })
}

/// The app `text` ends with, and what comes before it.
pub(crate) fn tailed<'a>(
    text: &'a str,
    lang: Lang,
    context: &Context,
) -> Option<(AppRef, &'a str)> {
    let [_, tail] = said(lang);
    told(tail, text, context).iter().find_map(|(said, app)| {
        let rest = without_end(text, said, glued(lang))?;
        Some((app_ref(app), rest))
    })
}
