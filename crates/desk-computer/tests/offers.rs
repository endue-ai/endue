//! What an element offers is asked for apart from the rest of it, and only where somebody reads it
//! (ADR 0980): to a Mac's app that is one more message for every element.

use desk_computer::Computer;
use desk_computer::ax::{self, Budget, Element, ElementRef, MAX_DEPTH, Node, Query, Source, Tree};
use desk_computer::fake::FakeComputer;

/// Rows of three, two deep, that write down what they are asked.
#[derive(Default)]
struct Asked {
    elements: usize,
    /// The paths of those asked what they offer.
    offers: Vec<Vec<u32>>,
}

impl Source for Asked {
    type Handle = Vec<u32>;

    fn children(&mut self, of: &Vec<u32>) -> Vec<Vec<u32>> {
        let below = |i| of.iter().copied().chain([i]).collect();
        (0..3).filter(|_| of.len() < 2).map(below).collect()
    }

    fn element(&mut self, of: &Vec<u32>) -> Element {
        self.elements += 1;
        Element::new("AXButton").title(format!("단추 {of:?}"))
    }

    fn actions(&mut self, of: &Vec<u32>) -> Option<Vec<String>> {
        self.offers.push(of.clone());
        Some(vec!["AXPress".to_owned()])
    }
}

const ALL: Budget = Budget::new(MAX_DEPTH, 100);

fn read(budget: Budget) -> (Tree, Asked) {
    let mut asked = Asked::default();
    let tree = ax::tree(&mut asked, 7, Vec::new(), Vec::new(), budget);
    (tree, asked)
}

#[test]
fn a_tree_says_what_each_element_offers_and_a_bare_one_never_asks() {
    for budget in [ALL, ALL.in_order(), Budget::new(1, 100), Budget::new(9, 5)] {
        let (full, asked) = read(budget);
        assert_eq!(asked.offers.len(), full.nodes as usize, "{budget:?}");
        assert_eq!(asked.elements, asked.offers.len(), "each is read once");
        let offer = |node: &&Node| node.element.actions == ["AXPress"];
        assert!(full.root.flatten().iter().all(offer));

        let (bare, asked) = read(budget.bare());
        assert_eq!(asked.offers, Vec::<Vec<u32>>::new(), "{budget:?}");
        assert_eq!((bare.nodes, bare.truncated), (full.nodes, full.truncated));
        // It is the same tree but for that.
        for (bare, full) in bare.root.flatten().iter().zip(full.root.flatten()) {
            let same = Element {
                actions: Vec::new(),
                ..full.element.clone()
            };
            assert_eq!(bare.element, same);
            assert_eq!(bare.child_count, full.child_count);
        }
    }
}

#[test]
fn a_search_asks_only_those_it_found() {
    let find = |query: &Query, budget| {
        let mut asked = Asked::default();
        let found = ax::find(&mut asked, Vec::new(), Vec::new(), query, budget);
        let paths = |found: &[Element]| found.iter().map(|e| e.path.clone()).collect::<Vec<_>>();
        (paths(&found), found, asked)
    };
    let one = Query::any().title("단추 [1, 2]");
    let (paths, found, asked) = find(&one, ALL);
    assert_eq!(paths, [vec![1, 2]]);
    assert_eq!(
        asked.offers, paths,
        "and of the {} it passed none",
        asked.elements
    );
    assert_eq!(found[0].actions, ["AXPress"]);

    let (paths, found, asked) = find(&one, ALL.bare());
    assert_eq!((paths.len(), asked.offers.len()), (1, 0));
    assert!(found[0].actions.is_empty());

    let (paths, _, asked) = find(&Query::any().limit(2), ALL);
    assert_eq!(
        (paths.len(), asked.offers.len()),
        (2, 2),
        "no more than asked for"
    );
    let (paths, _, asked) = find(&Query::any().limit(0), ALL);
    assert_eq!((paths.len(), asked.elements), (0, 0));
    let (paths, _, asked) = find(&Query::any().title("없는 것"), ALL);
    assert_eq!((paths.len(), asked.offers.len()), (0, 0));
}

/// Tells what it offers with the rest of it, as Windows and Linux do.
struct Whole;

impl Source for Whole {
    type Handle = ();

    fn children(&mut self, (): &()) -> Vec<()> {
        Vec::new()
    }

    fn element(&mut self, (): &()) -> Element {
        let mut element = Element::new("AXButton");
        element.actions = vec!["AXPick".to_owned()];
        element
    }
}

#[test]
fn what_comes_with_the_rest_of_an_element_stays() {
    for budget in [ALL, ALL.bare(), ALL.in_order()] {
        let tree = ax::tree(&mut Whole, 7, (), Vec::new(), budget);
        assert_eq!(tree.root.element.actions, ["AXPick"], "{budget:?}");
        let found = ax::find(&mut Whole, (), Vec::new(), &Query::any(), budget);
        assert_eq!(found[0].actions, ["AXPick"], "{budget:?}");
    }
}

#[test]
fn a_budget_stays_bare_however_far_it_goes() {
    let far = Budget::new(9_000, 9_000).bare();
    assert!(far.clamped().bare && far.in_order().bare && far.in_order().clamped().bare);
    assert!(!Budget::new(1, 1).in_order().bare && !Budget::default().bare);
    assert_eq!(far.bare(), far);
}

#[test]
fn the_fake_tells_them_apart_as_a_mac_does() {
    let mut button = Element::new("AXButton").title("저장");
    button.actions = vec!["AXPress".to_owned()];
    let app = Node::new(Element::new("AXApplication")).with(vec![Node::new(button)]);
    let fake = FakeComputer::new().with_tree(9, app);
    let app = ElementRef::app(9);
    let offers = |tree: Tree| tree.root.children[0].element.actions.clone();
    assert_eq!(offers(fake.tree(&app, ALL).unwrap()), ["AXPress"]);
    assert!(offers(fake.tree(&app, ALL.bare()).unwrap()).is_empty());
    let found = fake.find(&app, &Query::any().title("저장"), ALL).unwrap();
    assert_eq!(found[0].actions, ["AXPress"]);
}
