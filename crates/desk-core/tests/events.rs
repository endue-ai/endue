//! Event bus: publish to every live subscriber, prune the dropped ones.

use desk_bridge::BridgeEvent;
use desk_core::EventBus;
use serde_json::json;

fn changed(path: &str) -> BridgeEvent {
    serde_json::from_value(json!({
        "event": "fs.changed",
        "data": { "watchId": "w1", "path": path, "change": "modified" }
    }))
    .unwrap()
}

#[test]
fn every_subscriber_receives_a_published_event() {
    let bus = EventBus::new();
    let a = bus.subscribe();
    let b = bus.subscribe();
    bus.publish(changed("~/a.md"));
    assert_eq!(a.try_recv().unwrap(), changed("~/a.md"));
    assert_eq!(b.try_recv().unwrap(), changed("~/a.md"));
}

#[test]
fn events_arrive_in_publish_order() {
    let bus = EventBus::new();
    let a = bus.subscribe();
    bus.publish(changed("~/1"));
    bus.publish(changed("~/2"));
    assert_eq!(a.try_recv().unwrap(), changed("~/1"));
    assert_eq!(a.try_recv().unwrap(), changed("~/2"));
}

#[test]
fn dropped_subscribers_are_pruned() {
    let bus = EventBus::new();
    let kept = bus.subscribe();
    drop(bus.subscribe());
    assert_eq!(
        bus.publish(changed("~/a.md")),
        1,
        "delivered to the live subscriber only"
    );
    assert_eq!(bus.subscriber_count(), 1);
    assert!(kept.try_recv().is_ok());
}

#[test]
fn a_subscriber_to_some_events_is_sent_no_others() {
    let bus = EventBus::new();
    let some = bus.subscribe_to(
        |event| matches!(event, BridgeEvent::FsChanged(changed) if changed.data.path == "~/b"),
    );
    let sent = ["~/a", "~/b", "~/c", "~/b"].map(|path| bus.publish(changed(path)));
    assert_eq!(sent, [0, 1, 0, 1], "events sent to it");
    assert_eq!(some.try_iter().count(), 2);

    let every = bus.subscribe();
    let routed = [bus.subscribe_addressed(), bus.subscribe_addressed()];
    assert_eq!(bus.publish_to(vec!["app".into()], changed("~/a")), 3);
    drop(some);
    assert_eq!(
        bus.publish(changed("~/b")),
        3,
        "the dropped one is not counted"
    );
    assert_eq!(bus.subscriber_count(), 3);
    assert_eq!(every.try_iter().count(), 2);
    for router in routed {
        let to: Vec<_> = router.try_iter().map(|delivery| delivery.to).collect();
        assert_eq!(to, [Some(vec!["app".to_owned()]), None]);
    }
}
