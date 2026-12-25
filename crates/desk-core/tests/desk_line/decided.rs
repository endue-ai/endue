//! What the decision model says a line asks for is done in the desk's window in use too, unless the
//! line names another.

use std::sync::Arc;

use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;

use super::page_desk::me;
use super::quick_desk::MODEL;
use super::rig::Rig;

fn picking(tag: &str, picked: &[(&str, &str, f64)]) -> (Rig, Arc<FakeDecisions>) {
    let decisions = Arc::new(FakeDecisions::answering(Decision::picked(MODEL, picked)));
    let rig = Rig::before(tag, me(), Some(Arc::clone(&decisions)));
    rig.speaks("ko");
    (rig, decisions)
}

#[test]
fn what_the_model_picks_is_done_in_the_window_in_use() {
    let picked = ("action", "computer.window.close", 0.97);
    let (rig, decisions) = picking("desk-decided", &[picked]);
    let line = "이 창은 이제 그만 볼래";
    rig.all(&format!(
        r#"{line} | desk.windows.close {{"window":"w1"}} | 창을 닫았어요."#
    ));
    assert_eq!(decisions.asked().len(), 1);
    // It is not told of the desk's windows, and the line names another one.
    rig.brains("메모는 이제 그만 볼래");
    assert_eq!(decisions.asked().len(), 2);
    // What the words say themselves it is not asked.
    rig.all(r#"메모 창 닫아 줘 | desk.windows.close {"window":"w2"} | 창을 닫았어요."#);
    assert_eq!(decisions.asked().len(), 2);
}

#[test]
fn an_act_the_desk_does_not_do_there_is_the_brains() {
    let picked = ("action", "computer.copy", 0.97);
    let (rig, _) = picking("desk-decided-copy", &[picked]);
    rig.brains("이 부분 좀 따 놔 봐");
}
