//! How much is kept of what is said. A start has no thread that takes its lines, so all of them
//! wait, and its file shows which are left.

use super::*;

#[test]
fn a_thousand_lines_wait_and_the_oldest_others_are_counted() {
    let data = Data::new("room");
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    let start = Instant::now();
    for n in 1..=1_003 {
        let line = reports.line(Channel::Boot, LogLevel::Info, format!("line {n}"));
        line.say_at(start + MINUTE * n);
    }
    drop(starting);
    let left = data.entries("start.log");
    assert_eq!(left.len(), 1_001);
    let at = |n: usize| left[n].message.as_str();
    assert_eq!((at(0), at(999)), ("line 4", "line 1003"));
    assert_eq!(
        at(1_000),
        "3 lines are not in the log: too many waited for it"
    );
}

#[test]
fn a_message_is_at_most_what_the_log_takes() {
    let data = Data::new("cut");
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    // Two bytes each: it is characters that are counted.
    let (whole, longer) = ("é".repeat(8_000), "é".repeat(8_001));
    for message in [&whole, &longer] {
        let line = reports.line(Channel::Boot, LogLevel::Info, message.as_str());
        line.say();
    }
    drop(starting);
    let left = data.entries("start.log");
    assert_eq!(left[0].message, whole);
    assert_eq!(left[1].message, format!("{}…", "é".repeat(7_999)));
}

#[test]
fn a_long_subject_counts_by_its_first_200_characters() {
    let data = Data::new("subjects");
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    let (now, same) = (Instant::now(), "s".repeat(199));
    // The first two differ after 200 characters only, and the third one in the 200th.
    for subject in ["x, one", "x, two", "y"] {
        for _ in 0..5 {
            reports
                .line(Channel::WebHost, LogLevel::Warn, "it failed")
                .about("page", &format!("{same}{subject}"))
                .say_at(now);
        }
    }
    drop(starting);
    let left = data.entries("start.log");
    let pages: Vec<_> = left
        .iter()
        .map(|entry| entry.fields.as_ref().unwrap()["page"].as_str().unwrap())
        .map(|page| &page[199..])
        .collect();
    assert_eq!(pages, ["x, one", "x, one", "x, one", "y", "y", "y"]);
}
