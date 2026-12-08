use super::super::actions::start;
use super::super::tree::WebTree;
use super::*;
use desk_surface::generated::SurfaceA11yAction;

const MAIN: &str = "9D9444EE330F48C7D4DF15F10D49F329";

/// What a read of the page's whole tree is: the read, then Blink's context for it let go (#1039).
const READ: [&str; 3] = [
    "Accessibility.getFullAXTree",
    "Accessibility.enable",
    "Accessibility.disable",
];

/// A page whose document holds a button and a list that scrolls.
fn page() -> WebTree {
    let mut tree = WebTree::default();
    tree.events(&json!({ "ax_tree_id": MAIN, "events": [{ "event_type": "loadComplete", "id": 1 }],
        "updates": [{ "has_tree_data": true, "root_id": 1,
            "tree_data": { "tree_id": MAIN, "focus_id": 1, "focused_tree_id": MAIN, "title": "Notes" },
            "nodes": [
                { "id": 1, "role": "rootWebArea", "child_ids": [7, 11], "offset_container_id": 0,
                  "attributes": { "name": "Notes", "scrollX": 0, "scrollY": 0 },
                  "location": { "x": 0.0, "y": 0.0, "width": 800.0, "height": 600.0 }, "state": ["focusable"] },
                { "id": 7, "role": "button", "offset_container_id": 1, "state": ["focusable"],
                  "attributes": { "name": "Add", "defaultActionVerb": "press" },
                  "location": { "x": 400.0, "y": 120.0, "width": 160.0, "height": 56.0 } },
                { "id": 11, "role": "list", "offset_container_id": 1,
                  "attributes": { "name": "Items", "scrollable": true, "scrollX": 0, "scrollY": 0 },
                  "location": { "x": 32.0, "y": 300.0, "width": 400.0, "height": 200.0 } }
            ] }] }));
    tree
}

fn methods(commands: &[Command]) -> Vec<&'static str> {
    commands.iter().map(|(method, _, _)| *method).collect()
}

#[test]
fn a_scroll_read_lets_go_of_blinks_accessibility_context() {
    let mut devtools = DevTools::default();
    let commands = devtools.read_scrolls(vec![11]);
    assert_eq!(methods(&commands), READ);
    assert_eq!(commands[0].2, Some(Then::Scrollers(vec![11])));
    assert!(
        commands[1..].iter().all(|(_, _, then)| then.is_none()),
        "only the read is answered"
    );
    // They go out one after another, the read first.
    let ids: Vec<i64> = (devtools.queue(commands).iter())
        .filter_map(|message| serde_json::from_str::<Value>(message).ok())
        .filter_map(|message| message["id"].as_i64())
        .collect();
    let first = i64::from(FIRST_ID);
    assert_eq!(ids, [first, first + 1, first + 2]);
}

#[test]
fn an_action_on_a_node_of_the_page_lets_go_of_it_too() {
    let mut tree = page();
    let update = tree.update("s", 1.0).expect("the first update");
    let add = (update.nodes.iter())
        .find(|n| n.name.as_deref() == Some("Add"))
        .expect("the button");
    let action = SurfaceA11yAction {
        r#type: Default::default(),
        surface: "s".into(),
        node: add.id,
        action: Name::Click,
        value: None,
    };
    let (commands, presses) = start(&tree, &action);
    assert_eq!(methods(&commands), READ);
    assert!(matches!(
        commands[0].2,
        Some(Then::Resolve {
            ax: 7,
            action: Name::Click,
            value: None
        })
    ));
    assert!(presses.is_empty(), "DevTools names the node: no press yet");
}

#[test]
fn a_tree_that_starts_over_forgets_the_dom_nodes_of_the_one_before() {
    let mut devtools = DevTools::default();
    let answer = json!({ "nodes": [{ "nodeId": "11", "backendDOMNodeId": 40 }] });
    remember(&mut devtools.backends, &answer);
    // A known node's element is read at once, with no read of the tree.
    assert_eq!(
        methods(&devtools.read_scrolls(vec![11])),
        ["DOM.resolveNode"]
    );
    assert!(devtools.read_one());
    devtools.forget();
    assert_eq!(methods(&devtools.read_scrolls(vec![11])), READ);
}
