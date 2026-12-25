//! Her threads that leave the desk (ADR 0790): what the page's report says, and what of them is
//! drawn while the screen is shared.

use super::*;

#[test]
fn the_pages_report_names_each_threads_window() {
    let report: Report = serde_json::from_value(json!({
        "threads": [
            { "id": "1:app:os:com.apple.mail", "colour": "gold", "level": 0.5,
              "app": "com.apple.mail" },
            { "id": "1:app:os:#31", "colour": "amber", "level": 0.5, "window": 31 },
            { "id": "1:app:endue.files", "colour": "gold", "level": 0.4,
              "out": { "window": "w9", "x": 100, "y": 80, "w": 640, "h": 400 } },
            { "id": "1:app:os:", "colour": "red", "level": 1, "app": "  " },
        ],
        "eris": { "x": 664, "y": 109 }, "moves": true,
    }))
    .expect("the page's report reads");
    let targets: Vec<Target> = report.threads.iter().map(Thread::target).collect();
    assert_eq!(
        targets,
        [
            Target::App {
                app: Some("com.apple.mail".to_owned()),
                window: None
            },
            Target::App {
                app: None,
                window: Some(31)
            },
            Target::Ours(Frame::new(100.0, 80.0, 640.0, 400.0)),
            Target::App {
                app: None,
                window: None
            },
        ]
    );
    assert_eq!(report.eris, Some(Point { x: 664.0, y: 109.0 }));
    assert!(report.moves);
    assert!(report.threads.iter().all(|t| t.regions().is_empty()));
    let none: Report = serde_json::from_value(json!({ "threads": [], "eris": null }))
        .expect("an empty report reads");
    assert!(none.threads.is_empty() && none.eris.is_none());
    assert!(!none.moves, "a page that does not say keeps it still");
    assert!(serde_json::from_value::<Report>(json!({ "threads": 3 })).is_err());
}

#[test]
fn the_regions_of_her_answer_go_to_the_window_they_were_measured_in() {
    let thread: Thread = serde_json::from_value(json!({
        "id": "1:app:os:safari", "colour": "gold", "level": 0.5,
        "app": "Safari", "window": 21,
        "regions": [{ "x": 600, "y": 20, "width": 60, "height": 24, "kind": "write" }],
        "earlier": [{ "x": 40, "y": 80, "width": 400, "height": 22, "kind": "read" }],
    }))
    .expect("a thread with regions reads");
    assert_eq!(
        thread.regions(),
        [
            Region {
                frame: Frame::new(40.0, 80.0, 400.0, 22.0),
                write: false,
                now: false,
            },
            Region {
                frame: Frame::new(600.0, 20.0, 60.0, 24.0),
                write: true,
                now: true,
            },
        ]
    );
    // Without the window's number they could be in any of the app's windows: none.
    let unnamed = Thread {
        window: None,
        ..thread
    };
    assert!(unnamed.regions().is_empty());
}

/// The core's attention.changed, with `hud` as said and sharing held while it is false.
fn attention(hud: bool) -> desk_bridge::BridgeEvent {
    let state = json!({
        "active": if hud { json!([]) } else { json!(["sharing"]) },
        "unknown": [], "voice": hud, "hud": hud, "listen": true,
        "since": "2026-12-17T00:00:00Z",
    });
    desk_bridge::BridgeEvent::AttentionChanged(desk_bridge::AttentionChangedEvent {
        event: Default::default(),
        data: desk_bridge::AttentionChangedData {
            state: serde_json::from_value(state).expect("an attention state"),
        },
    })
}

#[test]
fn sharing_the_screen_hides_her_threads_with_the_marks_and_they_come_back_after() {
    let window = Frame::new(1500.0, 100.0, 600.0, 400.0);
    let strands = vec![Strand {
        from: Some((700.0, 300.0)),
        to: window,
        depth: 0,
        hue: Hue::Gold,
        level: 0.5,
        ..Strand::default()
    }];
    let covers = vec![window];
    let marks = Marks::default();
    // The screen is shared: the overlay's watcher veils the marks, and the threads go too.
    assert_eq!(super::super::veils(&attention(false)), Some(true));
    let hidden = with_threads(&marks, &strands, &covers, false);
    assert!(hidden.strands.is_empty() && hidden.covers.is_empty() && hidden.is_empty());
    // Sharing ends: they are drawn again, with what they keep off.
    assert_eq!(super::super::veils(&attention(true)), Some(false));
    let shown = with_threads(&marks, &strands, &covers, true);
    assert_eq!((shown.strands, shown.covers), (strands, covers));
}
