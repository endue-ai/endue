//! A signed market's app details (ADR 0916): `apps/{id}.json` beside its index, the commands each
//! app gives agents, as the endue app market serves them (`MarketAppDetail`). market.search reads
//! them, never market.list, so a read of the markets names no app (ADR 0913). A search asks every
//! listed app's detail it does not hold for that version, the same whatever is installed, and keeps
//! it by the entry's sha256; one that cannot be read is asked again after an hour, its last commands
//! serving meanwhile. A detail is not signed: its commands only rank a search. Only an app's own
//! commands count (their ids under its id), at most `MOST`. One search asks at most `MOST_ASKED`
//! details, the rest the next; once a market cannot be reached (no answer, unlike a status), it asks
//! that market nothing more and its other apps wait the hour too, so a market that is down costs a
//! search one wait at most.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;

use desk_bridge::{MarketAppCommand, MarketKind, MarketListing, MarketSigner};
use desk_update::verify::sha256_hex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core_market::resolve;
use crate::handler::Core;

/// The most commands one app's detail gives a search.
const MOST: usize = 64;
/// The most details one search asks.
const MOST_ASKED: usize = 32;
/// How long a detail that could not be read waits before it is asked again, in seconds.
const RETRY: u64 = 60 * 60;
/// The longest title and description kept, in characters.
const TITLE: usize = 200;
const DESCRIPTION: usize = 400;

/// A detail as the desk keeps it: for which bundle, its commands, and when it last failed.
#[derive(Default, Serialize, Deserialize)]
struct Kept {
    sha256: String,
    #[serde(default)]
    commands: Vec<MarketAppCommand>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    failed_at: Option<u64>,
}

impl Core {
    /// The commands the detail of each signed market app among `listings` names, by app id: kept
    /// for the entry's bundle, else asked now (unless it failed within the hour).
    pub(crate) fn market_details(
        &self,
        listings: &[MarketListing],
    ) -> BTreeMap<String, Vec<MarketAppCommand>> {
        let mut details = BTreeMap::new();
        let Some(dir) = self.details_dir() else {
            return details;
        };
        let now = self.unix_now();
        let (mut asked, mut down) = (0, BTreeSet::<String>::new());
        let signed = |l: &&MarketListing| {
            l.signer == Some(MarketSigner::Market) && l.entry.kind == MarketKind::App
        };
        for listing in listings.iter().filter(signed) {
            let id = &listing.entry.id;
            let url = resolve(&listing.market, &format!("apps/{id}.json"));
            let file = dir.join(format!("{}.json", sha256_hex(url.as_bytes())));
            let kept: Option<Kept> =
                (fs::read(&file).ok()).and_then(|bytes| serde_json::from_slice(&bytes).ok());
            let waits = |k: &Kept| k.failed_at.is_some_and(|at| now < at.saturating_add(RETRY));
            let held = kept.as_ref().filter(|k| k.sha256 == listing.entry.sha256);
            if let Some(kept) = held.filter(|k| k.failed_at.is_none() || waits(k)) {
                details.insert(id.clone(), kept.commands.clone());
                continue;
            }
            let last = kept.map(|k| k.commands).unwrap_or_default();
            let reachable = !down.contains(&listing.market);
            if reachable && asked >= MOST_ASKED {
                // Asked by a later search.
                details.insert(id.clone(), last);
                continue;
            }
            let got = reachable.then(|| self.get(&url));
            asked += usize::from(got.is_some());
            // A status is the market answering; anything else, it cannot be reached.
            if let Some(Err(why)) = &got
                && !why.contains(" answered ")
            {
                down.insert(listing.market.clone());
            }
            let read = (got.and_then(Result::ok)).and_then(|bytes| commands_of(&bytes, id));
            let failed_at = read.is_none().then_some(now);
            let commands = read.unwrap_or(last);
            let sha256 = listing.entry.sha256.clone();
            let keep = Kept {
                sha256,
                commands,
                failed_at,
            };
            if let Ok(bytes) = serde_json::to_vec(&keep) {
                let _ = fs::write(&file, bytes);
            }
            let commands = keep.commands;
            details.insert(id.clone(), commands);
        }
        details
    }

    /// Where the details are kept: beside the signed markets' state, made when missing.
    fn details_dir(&self) -> Option<PathBuf> {
        let dir = self.signed_dir()?.join("details");
        fs::create_dir_all(&dir).ok()?;
        Some(dir)
    }
}

/// The commands a detail of `id` names: none when it is not one, or names another app; only those
/// under `id`, each with a title, their words cut to length, at most `MOST`.
fn commands_of(bytes: &[u8], id: &str) -> Option<Vec<MarketAppCommand>> {
    let detail: Value = serde_json::from_slice(bytes).ok()?;
    if detail.get("id").and_then(Value::as_str) != Some(id) {
        return None;
    }
    let under = format!("{id}.");
    let listed = detail.get("commands_list")?.as_array()?;
    let commands = listed
        .iter()
        .filter_map(|c| serde_json::from_value::<MarketAppCommand>(c.clone()).ok())
        .filter(|c| c.id.starts_with(&under) && !c.title.trim().is_empty())
        .take(MOST)
        .map(|c| MarketAppCommand {
            title: cut(&c.title, TITLE),
            description: c.description.map(|d| cut(&d, DESCRIPTION)),
            titles: c.titles.map(|titles| {
                let plain = |l: &String| {
                    (2..=3).contains(&l.len()) && l.bytes().all(|b| b.is_ascii_lowercase())
                };
                let titles = titles
                    .into_iter()
                    .filter(|(l, t)| plain(l) && !t.trim().is_empty());
                titles.map(|(l, t)| (l, cut(&t, TITLE))).collect()
            }),
            id: c.id,
        })
        .collect();
    Some(commands)
}

/// `text` cut to `most` characters.
fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}
