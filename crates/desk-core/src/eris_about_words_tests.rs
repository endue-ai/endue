//! The words of what Eris knows of the app and the computer (ADR 0795).

use desk_update::{Channel, Chosen};

use super::*;

fn status(state: State, release: Option<&str>) -> Status {
    Status {
        state,
        version: "0.7.0".to_owned(),
        commit: None,
        channel: Channel::Beta,
        checked_at: Some("2026-12-17T01:00:00Z".to_owned()),
        release: release.map(|version| Chosen {
            version: version.to_owned(),
            commit: None,
            date: None,
            notes: None,
            target: "darwin-aarch64".to_owned(),
            url: String::new(),
            file: String::new(),
            size: 0,
            sha256: String::new(),
            signature: String::new(),
            release: String::new(),
        }),
        staged: false,
        received: None,
        total: None,
        reason: None,
        failure: None,
    }
}

#[test]
fn spans_and_sizes_read_as_people_say_them() {
    let secs = Duration::from_secs;
    assert_eq!(span(secs(30)), "under a minute");
    assert_eq!(span(secs(12 * 60)), "12 min");
    assert_eq!(span(secs(2 * 3_600 + 5 * 60)), "2 h 5 min");
    assert_eq!(span(secs(86_400 + 3 * 3_600)), "1 day 3 h");
    assert_eq!(span(secs(4 * 86_400 + 2 * 3_600 + 59)), "4 days 2 h");
    assert_eq!(memory(48 << 30), "48 GB");
    assert_eq!(memory((312 << 30) / 10), "31.2 GB");
    assert_eq!(storage(412_300_000_000), "412 GB");
    assert_eq!(storage(1_994_000_000_000), "2.0 TB");
    assert_eq!(storage(1_940_000_000_000), "1.9 TB");
    assert_eq!(storage(5_550_000_000), "5.6 GB");
}

#[test]
fn the_app_line_names_the_build_and_its_updates() {
    let mut app = App {
        version: "0.7.0".to_owned(),
        commit: Some("12ca778fe0".to_owned()),
        update: Some(status(State::Staged, Some("0.7.1"))),
        running: Duration::from_secs(7_500),
    };
    let line = app_line(&app);
    assert!(line.contains("version 0.7.0 (commit 12ca778)"), "{line}");
    assert!(
        line.contains("on the beta channel; version 0.7.1 is downloaded"),
        "{line}"
    );
    assert!(line.contains("started 2 h 5 min ago"), "{line}");
    app.update = Some(status(State::UpToDate, None));
    assert!(app_line(&app).contains("no newer build as of 2026-12-17T01:00:00Z"));
    app.update = Some(status(State::Available, Some("0.8.0")));
    assert!(app_line(&app).contains("version 0.8.0 is out and not downloaded yet"));
    app.version = WORKSPACE.to_owned();
    app.update = None;
    let line = app_line(&app);
    assert!(
        line.contains("a development build from commit 12ca778, it does not update itself"),
        "{line}"
    );
    app.commit = None;
    assert!(app_line(&app).contains("a development build with no release version"));
}

#[test]
fn a_computer_that_tells_nothing_has_no_line() {
    assert_eq!(computer_line(None, &Now::default()), None);
    let power = Power {
        battery: true,
        charge: Some(40),
        charging: Some(false),
        minutes_left: Some(95),
    };
    let now = Now {
        power: Some(power),
        ..Now::default()
    };
    let line = computer_line(None, &now).unwrap();
    assert!(
        line.starts_with(
            "This computer. As this turn starts: battery 40%, on battery, 1 h 35 min left."
        ),
        "{line}"
    );
    let desktop = Now {
        power: Some(Power::default()),
        ..Now::default()
    };
    assert!(
        computer_line(None, &desktop)
            .unwrap()
            .contains("no battery, on mains power")
    );
    let placed = Now {
        zone: Some("Asia/Seoul".to_owned()),
        ..Now::default()
    };
    let line = computer_line(None, &placed).unwrap();
    assert!(
        line.contains("As this turn starts: time zone Asia/Seoul."),
        "{line}"
    );
}
