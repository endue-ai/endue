//! The mouse by voice (ADR 0900): a grid over every display, a double click, a right click and a
//! drag on numbers, names and where the pointer is, and what asks first however it is pointed at.

#[path = "pointing/rig.rs"]
mod rig;

use desk_computer::Rect;
use desk_computer::ax::{AxAction, Element};
use desk_computer::fake::Call;
use desk_computer::input::Button;
use desk_handsfree::Heard;
use desk_spoken::Mark;
use rig::*;

#[test]
fn the_grid_covers_every_display_at_once_and_a_number_on_any_narrows_to_it() {
    let rig = rig("grid", finder());
    rig.done("격자");
    assert_eq!(rig.numbers(), (1..=18).collect::<Vec<_>>());
    {
        let tags = rig.drawn.tags.lock().unwrap();
        // The main display first, wherever the system lists it.
        assert_eq!(tags[0].frame, Rect::new(0.0, 0.0, 480.0, 300.0));
        assert_eq!(tags[9].frame, Rect::new(-1920.0, -180.0, 640.0, 360.0));
    }
    rig.done("십사 번");
    assert_eq!(rig.numbers(), (1..=9).collect::<Vec<_>>());
    assert!(rig.fake.posted().is_empty());
    rig.done("오");
    let mut seen = 0;
    assert_eq!(rig.presses(&mut seen), [(Button::Left, 1, -960.0, 360.0)]);
    assert!(rig.numbers().is_empty());

    // A number no cell has leaves the grid where it is.
    rig.done("격자");
    assert_eq!(rig.hear("19번").mark, Mark::Problem);
    assert_eq!(rig.numbers().len(), 18);

    // A mirror shows what another display does, and one that is off has no place.
    let mirror = display(3, Rect::new(0.0, 0.0, 1440.0, 900.0), false);
    let off = display(4, Rect::new(0.0, 0.0, 0.0, 0.0), false);
    rig.fake.arrange(vec![mirror, off, two().remove(1)]);
    rig.done("격자");
    assert_eq!(rig.numbers(), (1..=9).collect::<Vec<_>>());
    rig.fake.arrange(Vec::new());
    assert_eq!(rig.hear("격자").mark, Mark::Problem);
}

#[test]
fn a_click_is_double_or_right_on_a_number_a_name_or_where_the_pointer_is() {
    let rig = rig("clicks", finder());
    let mut seen = 0;
    rig.done("번호");
    rig.done("1번 더블 클릭해 줘");
    let twice = |x, y| [(Button::Left, 1, x, y), (Button::Left, 2, x, y)];
    assert_eq!(rig.presses(&mut seen), twice(160.0, 132.0));
    assert!(rig.numbers().is_empty());

    // The name as it reads wins over one that holds it, wherever it stands in the list.
    rig.done("보고서 더블 클릭");
    assert_eq!(rig.presses(&mut seen), twice(270.0, 270.0));
    rig.done("보고서.pdf를 오른쪽 클릭");
    assert_eq!(rig.presses(&mut seen), [(Button::Right, 1, 270.0, 240.0)]);
    // Where the pointer is now.
    rig.done("더블 클릭");
    assert_eq!(rig.presses(&mut seen), twice(270.0, 240.0));
    rig.done("클릭");
    assert_eq!(rig.presses(&mut seen), [(Button::Left, 1, 270.0, 240.0)]);
    // The cell's middle at once, however wide the grid is.
    rig.done("격자");
    rig.done("10번 우클릭");
    assert_eq!(rig.presses(&mut seen), [(Button::Right, 1, -1600.0, 0.0)]);
    assert!(rig.numbers().is_empty());
    // With no numbers on screen there is no third.
    assert_eq!(rig.hear("3번 더블 클릭").mark, Mark::Problem);
    assert!(rig.presses(&mut seen).is_empty());
}

#[test]
fn a_click_said_before_its_number_is_for_that_number_alone() {
    let rig = rig("before", finder());
    let mut seen = 0;
    rig.done("번호");
    rig.done("오른쪽 클릭");
    assert_eq!(rig.numbers(), [1, 2, 3]);
    assert!(rig.presses(&mut seen).is_empty());
    rig.done("일");
    assert_eq!(rig.presses(&mut seen), [(Button::Right, 1, 160.0, 132.0)]);
    // The next number is a press again, made with no pointer.
    rig.done("번호");
    rig.done("일");
    assert!(rig.presses(&mut seen).is_empty());
    let acts = rig.fake.acts();
    assert!(matches!(
        acts.last(),
        Some(Call::Perform(_, AxAction::Press))
    ));
    // Over the grid it waits for the last number, and "취소" forgets it.
    rig.done("격자");
    rig.done("더블 클릭");
    rig.done("오");
    assert!(rig.presses(&mut seen).is_empty());
    rig.done("오");
    let at = |clicks| (Button::Left, clicks, 720.0, 450.0);
    assert_eq!(rig.presses(&mut seen), [at(1), at(2)]);
    rig.done("격자");
    rig.done("더블 클릭");
    rig.done("취소");
    rig.done("격자");
    rig.done("오");
    rig.done("오");
    assert_eq!(rig.presses(&mut seen), [at(1)]);
}

#[test]
fn a_drag_goes_from_one_number_to_another_at_once_or_in_two_lines() {
    let rig = rig("drag", finder());
    rig.done("번호");
    rig.done("1번을 2번으로 끌어");
    assert_eq!(rig.dragged(), [(160.0, 132.0), (260.0, 132.0)]);
    assert!(rig.numbers().is_empty());

    // Held from the grid, it may go to any display: the whole grid is laid again.
    rig.done("격자");
    rig.done("3번 잡아");
    assert_eq!(rig.numbers().len(), 18);
    rig.done("14번");
    rig.done("오");
    assert_eq!(rig.dragged(), [(1200.0, 150.0), (-960.0, 360.0)]);

    // From a control to a place: what is held stays held while other numbers are drawn.
    rig.done("번호");
    rig.done("1번 잡아");
    rig.done("격자");
    rig.done("5번에 놓아");
    assert_eq!(rig.dragged(), [(160.0, 132.0), (720.0, 450.0)]);

    // Nothing is held any more, and a drag needs somewhere to go.
    let posted = rig.fake.posted().len();
    rig.done("번호");
    assert_eq!(rig.hear("2번에 놓아").mark, Mark::Problem);
    rig.done("번호");
    assert_eq!(rig.hear("1번을 1번으로 끌어").mark, Mark::Problem);
    rig.done("번호");
    assert_eq!(rig.hear("1번을 9번으로 끌어").mark, Mark::Problem);
    assert_eq!(rig.fake.posted().len(), posted);
}

#[test]
fn what_sends_or_destroys_asks_however_it_is_pointed_at() {
    let rig = rig("asks", finder());
    let mut seen = 0;
    let send = Rect::new(220.0, 120.0, 80.0, 24.0);
    let named = |title: &str| Element::new("AXButton").title(title).frame(send);
    rig.fake.put_under(send, named("보내기"));
    // A right click only shows a menu.
    rig.done("번호");
    rig.done("2번 오른쪽 클릭");
    assert_eq!(rig.presses(&mut seen).len(), 1);

    // The pointer is on it now: a click there is the same press.
    let asked = rig.hear("클릭");
    assert_eq!(asked.mark, Mark::Asking);
    assert!(asked.line.contains("클릭: 보내기"), "{}", asked.line);
    assert!(asked.line.contains("47"), "{}", asked.line);
    assert!(rig.presses(&mut seen).is_empty());
    rig.done("사십칠");
    assert_eq!(rig.presses(&mut seen), [(Button::Left, 1, 260.0, 132.0)]);

    // Another control stands there by the time the person answers.
    assert_eq!(rig.hear("더블 클릭").mark, Mark::Asking);
    rig.fake.put_under(send, named("모두 지우기"));
    let gone = rig.hear("사십칠");
    assert_eq!(gone.line, "찾지 못했어요: 보내기");
    assert!(rig.presses(&mut seen).is_empty());

    // By its number, by its name, and dropped on the Trash.
    rig.done("번호");
    assert_eq!(rig.hear("2번 더블 클릭").mark, Mark::Asking);
    rig.done("취소");
    let asked = rig.hear("보내기 버튼 눌러 줘");
    assert_eq!(asked.mark, Mark::Asking);
    rig.done("취소");
    rig.done("번호");
    let asked = rig.hear("1번을 3번으로 끌어");
    assert_eq!(asked.mark, Mark::Asking);
    assert!(asked.line.contains("휴지통"), "{}", asked.line);
    assert!(rig.presses(&mut seen).is_empty());
    rig.done("사십칠");
    assert_eq!(rig.dragged(), [(160.0, 132.0), (740.0, 612.0)]);
}

#[test]
fn a_control_is_clicked_where_it_is_now_and_never_where_it_was() {
    let rig = rig("moved", finder());
    let mut seen = 0;
    rig.done("번호");
    rig.fake.show(
        FINDER,
        window(vec![
            button("새로 만들기", 300.0, 400.0),
            button("보내기", 220.0, 120.0),
        ]),
    );
    rig.done("1번 우클릭");
    assert_eq!(rig.presses(&mut seen), [(Button::Right, 1, 340.0, 412.0)]);

    // Scrolled out of its window, under another app, or on a display that went away.
    rig.done("번호");
    rig.fake
        .show(FINDER, window(vec![button("새로 만들기", 300.0, 2000.0)]));
    assert_eq!(rig.hear("2번 우클릭").line, "찾지 못했어요: 새로 만들기");
    rig.fake.show(FINDER, finder());
    assert_eq!(rig.hear("지난달 보고.pdf 더블 클릭").mark, Mark::Problem);
    rig.done("번호");
    rig.fake.bring_to_front(NOTES);
    assert_eq!(rig.hear("1번 우클릭").mark, Mark::Problem);
    rig.done("격자");
    rig.done("14번");
    rig.fake.arrange(vec![two().remove(1)]);
    assert_eq!(rig.hear("오").mark, Mark::Problem);
    assert!(rig.presses(&mut seen).is_empty());
}

#[test]
fn a_number_never_reaches_what_came_to_stand_in_its_place() {
    let rig = rig("instead", finder());
    let mut seen = 0;
    let other = || {
        window(vec![
            button("모두 지우기", 120.0, 120.0),
            button("보내기", 220.0, 120.0),
        ])
    };
    // A press is refused by the driver, which finds another name there.
    let held_to = || match rig.fake.acts().last() {
        Some(Call::Perform(element, AxAction::Press)) => element.title.clone(),
        other => panic!("no press: {other:?}"),
    };
    for line in ["1번", "1번 더블 클릭", "2번을 1번으로 끌어"] {
        rig.fake.show(FINDER, finder());
        rig.done("번호");
        // The list changed under the numbers.
        rig.fake.show(FINDER, other());
        assert_eq!(rig.hear(line).line, "찾지 못했어요: 새로 만들기", "{line}");
        assert!(rig.presses(&mut seen).is_empty(), "{line}");
        assert_eq!(held_to().as_deref(), Some("새로 만들기"));
    }
    // It changed while the person was asked.
    rig.fake.show(FINDER, finder());
    assert_eq!(rig.hear("보내기 버튼 눌러 줘").mark, Mark::Asking);
    let gone = window(vec![
        button("새로 만들기", 120.0, 120.0),
        button("모두 지우기", 220.0, 120.0),
    ]);
    rig.fake.show(FINDER, gone);
    assert_eq!(rig.hear("사십칠").line, "찾지 못했어요: 보내기");
    assert_eq!(held_to().as_deref(), Some("보내기"));
    assert!(rig.presses(&mut seen).is_empty());
    // What was typed into a field meanwhile is not its name.
    let field = |typed: &str| {
        let field = Element::new("AXTextField").value(typed);
        let frame = Rect::new(120.0, 120.0, 300.0, 24.0);
        window(vec![desk_computer::ax::Node::new(
            field.frame(frame).actions(&["AXPress"]),
        )])
    };
    rig.fake.show(FINDER, field(""));
    rig.done("번호");
    rig.fake.show(FINDER, field("회의록"));
    rig.done("1번");
    assert_eq!(held_to(), None);
}

#[test]
fn a_name_is_found_as_people_say_it_and_a_digit_is_the_number_on_screen() {
    let keys = vec![button("7", 120.0, 200.0), button("1", 220.0, 200.0)];
    let rig = rig("names", window(keys));
    let pressed = || match rig.fake.acts().last() {
        Some(Call::Perform(element, AxAction::Press)) => element.path.clone(),
        other => panic!("no press: {other:?}"),
    };
    rig.done("1 눌러");
    assert_eq!(pressed(), [0, 1]);
    rig.done("번호");
    rig.done("1 눌러");
    assert_eq!(pressed(), [0, 0]);
    rig.fake.show(FINDER, finder());
    rig.done("새로 만들기 버튼 눌러 줘");
    assert_eq!(pressed(), [0, 0]);
}

#[test]
fn a_press_that_finds_nothing_called_so_is_hers_and_a_click_or_a_number_is_not() {
    let rig = rig("unfound", finder());
    let hers = |line: &str| match rig.session.hear(line, true) {
        Heard::Eris { text, shown } => {
            assert_eq!((text.as_str(), shown.mark), (line, Mark::Working));
            true
        }
        _ => false,
    };
    assert!(hers("없는 버튼 눌러"));
    assert_eq!(
        rig.hear("없는 버튼 더블 클릭").line,
        "찾지 못했어요: 없는 버튼"
    );
    // The numbers stay on screen for the next one; one that is not there is nothing to look for.
    rig.done("번호");
    assert!(hers("없는 버튼 눌러"));
    assert_eq!(rig.numbers(), [1, 2, 3]);
    assert_eq!(rig.hear("9 눌러").line, "찾지 못했어요: 9");
    assert_eq!(rig.numbers(), [1, 2, 3]);
    assert!(rig.presses(&mut 0).is_empty());
    // A step of a taught phrase, which was allowed as a whole, is not handed on by itself.
    let steps = ["없는 버튼 눌러".to_owned()];
    rig.session
        .teach("월말 정리", &steps)
        .expect("the phrase is taught");
    assert_eq!(rig.hear("월말 정리").line, "찾지 못했어요: 없는 버튼");
}

#[test]
fn once_more_makes_the_same_click_and_a_taught_phrase_points_too() {
    let rig = rig("again", finder());
    let mut seen = 0;
    rig.done("보고서 더블 클릭");
    rig.done("한 번 더");
    assert_eq!(rig.presses(&mut seen).len(), 4);
    let teach = |phrase: &str, steps: &[&str]| {
        let steps: Vec<String> = steps.iter().map(|step| (*step).to_owned()).collect();
        rig.session
            .teach(phrase, &steps)
            .expect("the phrase is taught");
    };
    teach("월말 정리", &["번호", "1번 더블 클릭"]);
    // A taught phrase is confirmed as a whole; here every step is one that runs at once.
    rig.done("월말 정리");
    assert_eq!(rig.presses(&mut seen).len(), 2);
    assert!(rig.numbers().is_empty());
    // One that would send what nobody was told of does not.
    teach("월초 정리", &["번호", "2번 더블 클릭"]);
    assert_eq!(rig.hear("월초 정리").mark, Mark::Problem);
    assert!(rig.presses(&mut seen).is_empty());
    // One that stops at a number leaves the rest to the person.
    teach("골라 줘 봐", &["번호", "오른쪽 클릭"]);
    rig.done("골라 줘 봐");
    assert_eq!(rig.numbers(), [1, 2, 3]);
    rig.done("일");
    assert_eq!(rig.presses(&mut seen), [(Button::Right, 1, 160.0, 132.0)]);
}

#[test]
fn what_can_be_said_shows_how_a_number_is_said() {
    let rig = rig("list", finder());
    rig.done("뭐라고 말할 수 있어");
    let list = rig.drawn.list.lock().unwrap();
    assert!(
        list.iter().any(|line| line == "3번을 7번으로 끌어"),
        "{list:?}"
    );
}
