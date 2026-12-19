//! What was on screen (ADR 0834, #1737): a window's text kept as a moment with its app, window,
//! page and time; Korean words found inside sentences; a moment kept 7 days after it was last on
//! screen; the last minutes or everything forgotten for good; and a search's answer naming when,
//! where, the words and the amount near them, with the cheaper of two places.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_memory::seen::{Capture, Hit, Kept, Seen, SeenQuery, amounts, cheapest};

const T0: u64 = 1_800_000_000;

fn folder(tag: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    std::env::temp_dir().join(format!(
        "desk-seen-{tag}-{}-{nanos}-{n}",
        std::process::id()
    ))
}

fn at(secs: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(T0 + secs)
}

fn capture(app: &str, title: &str, url: Option<&str>, text: &str) -> Capture {
    Capture {
        app: app.to_owned(),
        bundle: Some(format!("com.example.{}", app.to_lowercase())),
        pid: 412,
        window: Some(7),
        title: Some(title.to_owned()),
        url: url.map(str::to_owned),
        text: text.to_owned(),
    }
}

fn search(seen: &Seen, words: &str, now: u64) -> Vec<Hit> {
    let query = SeenQuery {
        words: words.to_owned(),
        limit: 10,
        ..SeenQuery::default()
    };
    seen.search(&query, at(now)).unwrap()
}

fn titles(hits: &[Hit]) -> Vec<String> {
    hits.iter()
        .map(|hit| hit.moment.title.clone().unwrap_or_default())
        .collect()
}

#[test]
fn a_korean_word_is_found_inside_a_sentence() {
    let seen = Seen::open(folder("korean")).unwrap();
    let shop = capture(
        "Safari",
        "MacBook Air - 쇼핑",
        Some("https://shop.example/item/1?ref=mail"),
        "오늘의특가 맥북에어가격은1,290,000원입니다\n무료배송",
    );
    seen.keep(&shop, at(0)).unwrap();
    let notes = capture("Notes", "회의록", None, "다음주회의는 화요일 오후 세시");
    seen.keep(&notes, at(5)).unwrap();

    // Two syllables, inside a run of Hangul without spaces.
    assert_eq!(titles(&search(&seen, "가격", 10)), ["MacBook Air - 쇼핑"]);
    // Four syllables, across what a person reads as two words.
    assert_eq!(
        titles(&search(&seen, "에어가격", 10)),
        ["MacBook Air - 쇼핑"]
    );
    // A particle on the word asked is not in the text.
    assert_eq!(titles(&search(&seen, "회의는", 10)), ["회의록"]);
    assert_eq!(titles(&search(&seen, "화요일에", 10)), ["회의록"]);
    // Latin words in another case, and the page's address.
    assert_eq!(
        titles(&search(&seen, "MACBOOK", 10)),
        ["MacBook Air - 쇼핑"]
    );
    assert_eq!(
        titles(&search(&seen, "shop.example", 10)),
        ["MacBook Air - 쇼핑"]
    );
    assert_eq!(
        titles(&search(&seen, "무료배송", 10)),
        ["MacBook Air - 쇼핑"]
    );
    // The moment holding more of the words comes first.
    let both = search(&seen, "회의 가격 무료", 10);
    assert_eq!(titles(&both), ["MacBook Air - 쇼핑", "회의록"]);
    assert_eq!(both[0].words, ["가격", "무료"]);
}

#[test]
fn an_unchanged_window_is_kept_once() {
    let seen = Seen::open(folder("once")).unwrap();
    let page = capture("Safari", "Docs", None, "Install with pnpm");
    let first = seen.keep(&page, at(0)).unwrap();
    let Kept::New(id) = first else {
        panic!("the first read is a new moment: {first:?}");
    };
    assert_eq!(seen.keep(&page, at(30)).unwrap(), Kept::Same(id));
    let status = seen.status(at(31)).unwrap();
    assert_eq!(status.kept, 1);
    assert_eq!(status.oldest, Some(at(0)));
    assert_eq!(status.newest, Some(at(30)));
    assert!(status.bytes > 0);
    // Changed text is a new moment; the old one stays as it was.
    let changed = capture(
        "Safari",
        "Docs",
        None,
        "Install with pnpm, then run just dev",
    );
    assert!(matches!(seen.keep(&changed, at(60)).unwrap(), Kept::New(other) if other != id));
    let moment = seen.get(id, at(61)).unwrap().unwrap();
    assert_eq!((moment.at, moment.until), (at(0), at(30)));
    assert_eq!(seen.status(at(61)).unwrap().kept, 2);
}

#[test]
fn text_older_than_seven_days_is_gone() {
    let seen = Seen::open(folder("week")).unwrap();
    seen.keep(
        &capture("Mail", "Invoice", None, "Invoice 4471 due Friday"),
        at(0),
    )
    .unwrap();
    let week = 7 * 24 * 60 * 60;
    assert_eq!(search(&seen, "invoice", week - 1).len(), 1);
    // Past the week it is never answered, before it is even deleted.
    assert!(search(&seen, "invoice", week + 1).is_empty());
    assert_eq!(seen.status(at(week + 1)).unwrap().kept, 0);
    assert_eq!(seen.prune(at(week + 1)).unwrap(), 1);
    assert_eq!(seen.prune(at(week + 2)).unwrap(), 0);
    // A moment seen again later is kept a week from then.
    let later = capture("Mail", "Invoice", None, "Invoice 4472 due Monday");
    seen.keep(&later, at(week)).unwrap();
    seen.keep(&later, at(2 * week - 10)).unwrap();
    assert_eq!(seen.prune(at(2 * week)).unwrap(), 0);
    assert_eq!(search(&seen, "4472", 2 * week).len(), 1);
}

#[test]
fn forgetting_the_last_minutes_leaves_what_came_before() {
    let dir = folder("forget");
    let seen = Seen::open(&dir).unwrap();
    seen.keep(
        &capture("Safari", "Morning", None, "Zanzibar ferry times"),
        at(0),
    )
    .unwrap();
    seen.keep(
        &capture("Safari", "Later", None, "Zanzibar hotel prices"),
        at(20 * 60),
    )
    .unwrap();
    // The last ten minutes, at 25 minutes: only what was on screen after 15 minutes goes.
    assert_eq!(seen.forget_since(at(15 * 60)).unwrap(), 1);
    assert_eq!(titles(&search(&seen, "zanzibar", 25 * 60)), ["Morning"]);

    seen.keep(
        &capture("Notes", "Secret", None, "Quetzalcoatl"),
        at(26 * 60),
    )
    .unwrap();
    assert_eq!(seen.forget_all().unwrap(), 2);
    assert!(search(&seen, "zanzibar", 30 * 60).is_empty());
    assert_eq!(seen.status(at(30 * 60)).unwrap().kept, 0);
    drop(seen);
    let bytes = std::fs::read(dir.join(desk_memory::seen::FILE)).unwrap();
    for word in ["Zanzibar", "Quetzalcoatl", "ferry times"] {
        let found = bytes.windows(word.len()).any(|w| w == word.as_bytes());
        assert!(!found, "{word} stayed in the file");
    }
    // A store opened again is still empty.
    let seen = Seen::open(&dir).unwrap();
    assert_eq!(seen.status(at(31 * 60)).unwrap().kept, 0);
}

#[test]
fn an_answer_names_when_where_and_the_words() {
    let seen = Seen::open(folder("answer")).unwrap();
    let page = capture(
        "Google Chrome",
        "Flights to Jeju",
        Some("https://air.example/search?from=GMP&to=CJU"),
        "Gimpo to Jeju, Saturday 9:40\nFare from ₩89,000 per person\nBaggage 15 kg included",
    );
    seen.keep(&page, at(0)).unwrap();
    seen.keep(&page, at(90)).unwrap();
    let hits = search(&seen, "jeju fare", 100);
    assert_eq!(hits.len(), 1);
    let hit = &hits[0];
    assert_eq!(hit.moment.app, "Google Chrome");
    assert_eq!(
        hit.moment.bundle.as_deref(),
        Some("com.example.google chrome")
    );
    assert_eq!(hit.moment.title.as_deref(), Some("Flights to Jeju"));
    assert_eq!(
        hit.moment.url.as_deref(),
        Some("https://air.example/search?from=GMP&to=CJU")
    );
    assert_eq!((hit.moment.at, hit.moment.until), (at(0), at(90)));
    assert_eq!(hit.moment.window, Some(7));
    assert_eq!(hit.words, ["jeju", "fare"]);
    assert!(hit.snippet.contains("Gimpo to Jeju"), "{}", hit.snippet);
    assert!(!hit.snippet.contains('\n'));
    let amount = hit.amount.as_ref().unwrap();
    assert_eq!((amount.text.as_str(), amount.currency), ("₩89,000", "KRW"));
    // Without words, the latest moments come.
    assert_eq!(titles(&search(&seen, "", 100)), ["Flights to Jeju"]);
}

#[test]
fn different_prices_in_two_places_are_told_apart() {
    let read = |text: &str| -> Vec<(String, &'static str, f64)> {
        amounts(text)
            .into_iter()
            .map(|(_, a)| (a.text, a.currency, a.value))
            .collect()
    };
    assert_eq!(
        read("판매가 ₩1,390,000"),
        [("₩1,390,000".to_owned(), "KRW", 1_390_000.0)]
    );
    assert_eq!(
        read("할인가 1,290,000원"),
        [("1,290,000원".to_owned(), "KRW", 1_290_000.0)]
    );
    assert_eq!(
        read("Now $1,299.00"),
        [("$1,299.00".to_owned(), "USD", 1299.0)]
    );
    assert_eq!(
        read("Preis 1.299,00 €"),
        [("1.299,00 €".to_owned(), "EUR", 1299.0)]
    );
    assert_eq!(
        read("129만원"),
        [("129만원".to_owned(), "KRW", 1_290_000.0)]
    );
    assert!(read("MacBook Air 13 M4, 2026").is_empty());

    let seen = Seen::open(folder("prices")).unwrap();
    let a = capture(
        "Safari",
        "MacBook Air 13 - Shop A",
        Some("https://shop-a.example/item/123"),
        "맥북 에어 13 M4 판매가 ₩1,390,000 무료배송",
    );
    let b = capture(
        "Google Chrome",
        "MacBook Air 13 | Shop B",
        Some("https://shop-b.example/p/air"),
        "맥북에어 13형 M4 할인가 1,290,000원 (카드 할인 포함)",
    );
    let Kept::New(first) = seen.keep(&a, at(0)).unwrap() else {
        panic!("a new moment");
    };
    let Kept::New(second) = seen.keep(&b, at(600)).unwrap() else {
        panic!("a new moment");
    };
    let hits = search(&seen, "맥북", 700);
    assert_eq!(hits.len(), 2);
    let priced: Vec<(u64, &desk_memory::seen::Amount)> = hits
        .iter()
        .filter_map(|hit| Some((hit.moment.id, hit.amount.as_ref()?)))
        .collect();
    assert_eq!(priced.len(), 2, "each place shows its price");
    assert_eq!(cheapest(&priced), Some(second));
    assert_ne!(first, second);
    // Two places at one price differ in nothing.
    let same: Vec<(u64, &desk_memory::seen::Amount)> = vec![priced[0], (9, priced[0].1)];
    assert_eq!(cheapest(&same), None);
}
