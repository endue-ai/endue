//! Asking within a deadline (#1679): the answer when it comes in time, `Late` when it does not,
//! and the call left to run to its end either way.

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_intent::fake::FakeDecisions;
use desk_intent::{Asked, Catalogue, Decide, Decision, There, ask_within, questions};

fn request() -> desk_intent::DecisionRequest {
    questions(&Catalogue::builtin(), "too loud", &There::default())
}

#[test]
fn an_answer_in_time_comes() {
    let answer = Decision::undecided("timeout");
    let decide: Arc<dyn Decide> = Arc::new(FakeDecisions::answering(answer.clone()));
    let asked = ask_within(&decide, request(), Duration::from_millis(500));
    assert_eq!(asked, Asked::Came(Ok(answer)));
    let failing: Arc<dyn Decide> = Arc::new(FakeDecisions::failing());
    let asked = ask_within(&failing, request(), Duration::from_millis(500));
    assert!(matches!(asked, Asked::Came(Err(_))), "{asked:?}");
}

#[test]
fn a_late_answer_is_not_waited_for_and_its_call_still_ends() {
    let slow = Arc::new(
        FakeDecisions::answering(Decision::undecided("timeout")).after(Duration::from_millis(400)),
    );
    let decide = Arc::clone(&slow) as Arc<dyn Decide>;
    let start = Instant::now();
    let asked = ask_within(&decide, request(), Duration::from_millis(50));
    assert_eq!(asked, Asked::Late);
    assert!(
        start.elapsed() < Duration::from_millis(300),
        "{:?}",
        start.elapsed()
    );
    // The call was made, and the thread holding it lets go once it ends.
    assert_eq!(slow.asked().len(), 1);
    drop(decide);
    let ended = Instant::now() + Duration::from_secs(2);
    while Arc::strong_count(&slow) > 1 {
        assert!(Instant::now() < ended, "the call ran to its end");
        std::thread::sleep(Duration::from_millis(20));
    }
}
