//! market.search (ADR 0916): every entry market.list gives, ranked by its words and what it can do
//! with the scoring the official apps use (`tool_rank`). An entry's own words count (its name, id
//! and tags where they name it, its description and publisher where they describe it), and so do
//! its commands: the catalog's titles in every language and keywords for an official app
//! (`official_tools::App`), the commands its market's detail serves for a signed market's app
//! (`core_market_details`). Its score is the best of these. What only the letters of an id, name,
//! description or publisher meet is found too, at 0, after the word matches; a tie keeps
//! market.list's order. `does` names up to `DOES` commands the words met most, in the asked
//! language where the entry has it, English else.

use desk_bridge::{
    CommandInfo, MarketAppCommand, MarketFound, MarketListing, MarketSearchParams,
    MarketSearchResult,
};

use crate::handler::{Answer, Core, json};
use crate::official_tools::Catalog;
use crate::tool_rank::{Said, terms};

/// The most commands a found entry names.
const DOES: usize = 3;

impl Core {
    pub(crate) fn market_search(&self, caller: &str, params: MarketSearchParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let (found, _) = self.listed_with_official();
        let kind = params.kind;
        let listings: Vec<MarketListing> = (found.into_iter())
            .map(|f| self.market_listing(f))
            .filter(|l| kind.is_none_or(|kind| l.entry.kind == kind))
            .collect();
        let query = params.query.trim();
        let asked = terms(query);
        if query.is_empty() {
            let entries = listings.into_iter().map(|listing| MarketFound {
                listing,
                score: 0,
                does: Vec::new(),
            });
            return json(&MarketSearchResult {
                entries: entries.collect(),
            });
        }
        let language = params.language.as_deref().map_or("en", primary);
        let letters = query.to_lowercase();
        let details = if asked.is_empty() {
            Default::default()
        } else {
            self.market_details(&listings)
        };
        let catalog = self.official_tools.catalog();
        let mut found: Vec<(usize, MarketFound)> = (listings.into_iter().enumerate())
            .filter_map(|(n, listing)| {
                let commands = details.get(&listing.entry.id).map(Vec::as_slice);
                let (score, does) = weigh(&listing, &asked, language, &catalog, commands);
                let met = score > 0 || by_letters(&listing, &letters);
                let score = u64::from(score);
                met.then_some((
                    n,
                    MarketFound {
                        listing,
                        score,
                        does,
                    },
                ))
            })
            .collect();
        // The best first; a tie keeps market.list's order.
        found.sort_by_key(|(n, f)| (std::cmp::Reverse(f.score), *n));
        json(&MarketSearchResult {
            entries: found.into_iter().map(|(_, f)| f).collect(),
        })
    }
}

/// What `listing` scores on `asked`, and the titles of the commands that bear most on it.
fn weigh(
    listing: &MarketListing,
    asked: &[String],
    language: &str,
    catalog: &Catalog,
    commands: Option<&[MarketAppCommand]>,
) -> (u32, Vec<String>) {
    if asked.is_empty() {
        return (0, Vec::new());
    }
    let entry = &listing.entry;
    let described = format!(
        "{} {}",
        entry.description.as_deref().unwrap_or(""),
        entry.publisher
    );
    let own = Said::of(
        &info(
            local(&entry.id),
            &entry.name,
            &described,
            entry.tags.clone(),
        ),
        &[],
    );
    let own = own.score(asked);
    if let Some(app) = catalog.app(&entry.id) {
        let does = app.titles(asked, language, DOES);
        return (
            own.max(app.score(asked)),
            does.into_iter().map(str::to_owned).collect(),
        );
    }
    let names = [entry.name.clone()];
    let mut scored: Vec<(u32, &MarketAppCommand)> = (commands.unwrap_or_default().iter())
        .map(|c| {
            let keywords = c.titles.as_ref().map(|t| t.values().cloned().collect());
            let described = c.description.as_deref().unwrap_or("");
            let said = Said::of(&info(local(&c.id), &c.title, described, keywords), &names);
            (said.score(asked), c)
        })
        .filter(|(score, _)| *score > 0)
        .collect();
    scored.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    let best = scored.first().map_or(0, |(score, _)| *score);
    let said = |c: &MarketAppCommand| {
        let titles = c.titles.as_ref().and_then(|t| t.get(language));
        titles.unwrap_or(&c.title).clone()
    };
    let does = scored.iter().take(DOES).map(|(_, c)| said(c)).collect();
    (own.max(best), does)
}

/// A command or an entry as the ranking reads one.
fn info(id: &str, title: &str, description: &str, keywords: Option<Vec<String>>) -> CommandInfo {
    CommandInfo {
        id: id.to_owned(),
        title: title.to_owned(),
        description: Some(description.to_owned()),
        keywords,
        args_schema: None,
        result_schema: None,
        undo: None,
        agent: None,
        read_only: None,
        irreversible: None,
        risk: None,
        when: None,
        provider: String::new(),
    }
}

/// An id without its first segment: a market's or publisher's prefix bears on no one app.
fn local(id: &str) -> &str {
    id.split_once('.').map_or(id, |(_, rest)| rest)
}

/// A language tag's first part: `ko` of `ko-KR`.
fn primary(tag: &str) -> &str {
    tag.split('-').next().unwrap_or("en")
}

/// Whether the letters of `query` (lowercased) are in the entry's id, name, description or publisher.
fn by_letters(listing: &MarketListing, query: &str) -> bool {
    let entry = &listing.entry;
    let description = entry.description.as_deref().unwrap_or("");
    [
        entry.id.as_str(),
        &entry.name,
        description,
        &entry.publisher,
    ]
    .iter()
    .any(|part| part.to_lowercase().contains(query))
}
