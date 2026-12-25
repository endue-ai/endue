//! What a line says of where its page opens: "크롬에서", "in a new tab".

use std::cmp::Reverse;

use super::Reader;
use crate::text::{cuts, glued, normalize, squeeze};
use crate::within::app_ref;
use crate::{App, AppRef};

/// A way a line may say it.
pub(super) struct Phrase {
    pub said: String,
    pub browser: Option<AppRef>,
    pub tab: bool,
}

/// A line without what it says of where its page opens, and what that was.
#[derive(Clone, Default)]
pub(super) struct Placed {
    pub rest: String,
    pub browser: Option<AppRef>,
    pub tab: bool,
}

impl Reader<'_> {
    /// What the line may say of where its page opens, the longest first: only what is somewhere in it,
    /// so a long text is not looked through for each way there is.
    pub fn phrases(&self) -> &[Phrase] {
        self.phrases.get_or_init(|| {
            let line = squeeze(&normalize(self.line));
            let has = |said: &str| line.contains(&squeeze(said));
            let browsers = (self.browsers)().iter();
            let named: Vec<(&App, String)> = browsers
                .flat_map(|app| app.names.iter().map(move |name| (app, normalize(name))))
                .filter(|(_, name)| !name.is_empty() && has(name))
                .collect();
            let mut all = Vec::new();
            for (said, tab) in &self.ways.places {
                let mut put = |said: String, browser| {
                    let said = normalize(&said);
                    if has(&said) {
                        all.push(Phrase {
                            said,
                            browser,
                            tab: *tab,
                        });
                    }
                };
                if !said.contains("{}") {
                    put(said.clone(), None);
                    continue;
                }
                for (app, name) in &named {
                    put(said.replace("{}", name), Some(app_ref(app)));
                }
            }
            all.sort_by_key(|phrase| Reverse(phrase.said.len()));
            all
        })
    }

    /// `said` with one more of what it says of where its page opens gone each time, wherever that
    /// stands or only at the `start`.
    pub fn placed(&self, said: &str, start: bool) -> Vec<Placed> {
        let mut all: Vec<Placed> = Vec::new();
        let mut now = Placed {
            rest: said.to_owned(),
            ..Placed::default()
        };
        while let Some(next) = self.less(&now, start) {
            all.push(next.clone());
            now = next;
        }
        all
    }

    fn less(&self, now: &Placed, start: bool) -> Option<Placed> {
        let new = |phrase: &&Phrase| match phrase.browser {
            Some(_) => now.browser.is_none(),
            None => !now.tab,
        };
        let glued = glued(self.lang);
        let phrases = || self.phrases().iter().filter(new);
        let apart = phrases().map(|phrase| (phrase, true));
        let joined = phrases().map(|phrase| (phrase, !glued));
        apart.chain(joined).find_map(|(phrase, ends)| {
            let cuts = cuts(&now.rest, &phrase.said, [!glued, ends]);
            let mut cuts = cuts
                .into_iter()
                .filter(|(first, _)| !start || first.is_empty());
            let (first, rest) = cuts.next()?;
            let rest = format!("{first} {rest}");
            (!normalize(&rest).is_empty()).then(|| Placed {
                rest: rest.trim().to_owned(),
                browser: phrase.browser.clone().or_else(|| now.browser.clone()),
                tab: phrase.tab || now.tab,
            })
        })
    }
}
