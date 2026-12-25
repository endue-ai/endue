//! What the desk sends when it reads its markets by itself (#1951, ADR 0913): market.list fetches only
//! each market's own files by their fixed URLs, with no query, the same whatever is installed, so a
//! market never learns which apps a desk has. The network is a map the test gives, never the real one.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::collections::BTreeSet;

use serde_json::json;
use signed_market::*;
use support::home;

const APPS: [&str; 2] = ["market.clock", "market.notes"];

/// A desk of its own on the one test market, `installed` of its apps at 1.0.0 and the market at 1.1.0.
fn read_after_installing(name: &str, installed: &[&str]) -> Vec<String> {
    let (home, web, key) = (home(name), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    let old: Vec<Listed> = APPS
        .iter()
        .map(|id| Listed(id, "1.0.0", json!([])))
        .collect();
    publish(&web, &key, &old, 100);
    for id in installed {
        install(&core, id).unwrap();
    }
    let new: Vec<Listed> = APPS
        .iter()
        .map(|id| Listed(id, "1.1.0", json!([])))
        .collect();
    publish(&web, &key, &new, 200);
    web.asked();
    list(&core);
    web.asked()
}

#[test]
fn a_read_fetches_only_the_markets_own_files_by_fixed_urls() {
    let asked = read_after_installing("watch-own-files", &APPS);
    let own: BTreeSet<String> = [INDEX, WITHDRAWN]
        .iter()
        .flat_map(|url| [url.to_string(), format!("{url}.minisig")])
        .collect();
    assert!(!asked.is_empty(), "the read asked for nothing");
    for url in &asked {
        assert!(
            own.contains(url),
            "{url} is not one of the market's own files"
        );
        assert!(
            !url.contains('?') && !url.contains('#'),
            "{url} carries a query"
        );
        for id in APPS {
            assert!(!url.contains(id), "{url} names {id}");
        }
    }
}

#[test]
fn a_read_asks_the_same_whatever_is_installed() {
    let none = read_after_installing("watch-none", &[]);
    let one = read_after_installing("watch-one", &APPS[..1]);
    let both = read_after_installing("watch-both", &APPS);
    let set = |urls: &[String]| urls.iter().cloned().collect::<BTreeSet<_>>();
    assert_eq!(set(&none), set(&one));
    assert_eq!(set(&none), set(&both));
}
