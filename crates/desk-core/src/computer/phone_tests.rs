//! The phone's screen as the desk reads it: what a place is named by, and what stays the person's.

use std::sync::atomic::{AtomicU8, Ordering};

use desk_computer::fake::{Call, FakeComputer};
use desk_computer::input::Button;
use desk_computer::keys::Chord;
use desk_computer::screen::{Screenshot, WindowScope};

use super::*;

const PHONE: Rect = Rect {
    x: 900.0,
    y: 100.0,
    width: 320.0,
    height: 700.0,
};

fn line(text: &str, x: f64, y: f64) -> TextLine {
    let wide = f64::from(u32::try_from(text.chars().count()).unwrap()) * 14.0;
    TextLine {
        text: text.to_owned(),
        frame: Rect::new(x - wide / 2.0, y - 9.0, wide, 18.0),
        confidence: Some(1.0),
    }
}

fn mirror() -> App {
    App {
        pid: 77,
        name: "iPhone 미러링".to_owned(),
        bundle_id: Some("com.apple.ScreenContinuity".to_owned()),
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }
}

/// The next phone's picture: each has one of its own, as other words look other.
fn picture() -> Screenshot {
    static NEXT: AtomicU8 = AtomicU8::new(0);
    let shade = NEXT.fetch_add(1, Ordering::Relaxed);
    Screenshot::solid(PHONE, 0.1, [shade, 0, 0, 255]).unwrap()
}

/// A phone that shows `lines`, read round `at` and whole.
fn phone(lines: Vec<TextLine>, at: Point) -> FakeComputer {
    let window = Window {
        id: 5,
        pid: 77,
        app: "iPhone 미러링".to_owned(),
        bundle_id: mirror().bundle_id,
        title: None,
        bounds: PHONE,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    };
    let shot = picture();
    FakeComputer::new()
        .with_apps(vec![mirror()])
        .with_windows(vec![window])
        .with_screenshot(Target::Region(band(PHONE, at)), shot.clone())
        .with_screenshot(Target::Window(5), shot)
        .with_text(lines)
}

fn click(at: Point) -> Vec<Action> {
    vec![Action::Mouse(Mouse::Click {
        at,
        button: Button::Left,
        count: 1,
    })]
}

fn why(fake: &FakeComputer, reach: &Reach, actions: &[Action]) -> Option<&'static str> {
    closed(fake, reach, [Some(&mirror()), None], actions)
}

/// Whether a press at `at` of a phone that shows `lines` is refused, and why.
fn press(lines: Vec<TextLine>, at: Point) -> Option<&'static str> {
    why(&phone(lines, at), &Reach::Point(at), &click(at))
}

#[test]
fn a_place_is_named_by_its_words_its_row_or_the_name_under_an_icon() {
    let lines = [
        line("배달한끼", 960.0, 235.0),
        line("지도", 1040.0, 235.0),
        line("장바구니 보기", 1060.0, 700.0),
    ];
    let named = |x: f64, y: f64| naming(&lines, Point::new(x, y)).map(|l| l.text.as_str());
    assert_eq!(named(960.0, 235.0), Some("배달한끼"));
    assert_eq!(named(958.0, 200.0), Some("배달한끼"), "the icon over it");
    assert_eq!(named(1044.0, 198.0), Some("지도"));
    assert_eq!(named(930.0, 705.0), Some("장바구니 보기"), "a wide button");
    assert_eq!(named(1060.0, 450.0), None);
    assert_eq!(naming(&[], Point::new(1.0, 1.0)), None);
}

#[test]
fn the_control_of_a_place_is_a_button_with_those_words() {
    let at = Point::new(1060.0, 700.0);
    let fake = phone(vec![line("같은 메뉴 담기", 1060.0, 700.0)], at);
    let window = fake.window_at(at).unwrap().unwrap();
    let element = control(&fake, Some(&window), at).unwrap();
    assert_eq!(element.name(), Some("같은 메뉴 담기"));
    assert_eq!(element.role, "AXButton");
    // The same picture is read once, however often it is looked at.
    let reads = || {
        fake.calls()
            .iter()
            .filter(|c| **c == Call::ReadText)
            .count()
    };
    let before = reads();
    control(&fake, Some(&window), at).unwrap();
    assert_eq!(reads(), before);
    // Another app's window is not read at all.
    let other = Window {
        bundle_id: Some("com.apple.Safari".to_owned()),
        ..window
    };
    assert_eq!(control(&fake, Some(&other), at), None);
    let text =
        "가게 사정에 따라 도착 시간이 달라질 수 있으니 주문하기 전에 꼭 확인해 주세요 고객님";
    let long = phone(vec![line(text, 1060.0, 700.0)], at);
    let window = long.window_at(at).unwrap().unwrap();
    let element = control(&long, Some(&window), at).unwrap();
    assert_eq!(element.role, "AXStaticText", "a line of text, no button");
}

#[test]
fn paying_and_ordering_are_refused_in_every_language_of_the_desk() {
    let at = Point::new(1060.0, 740.0);
    for name in [
        "결제하기",
        "21,000원 결제하기",
        "주문하기",
        "송금",
        "Place order",
        "Buy now",
        "購入する",
        "立即支付",
        "Payer maintenant",
        "Jetzt kaufen",
    ] {
        let why = press(vec![line(name, 1060.0, 740.0)], at);
        assert_eq!(why, Some(PAYS), "{name}");
    }
    for name in [
        "장바구니 보기",
        "주문내역",
        "같은 메뉴 담기",
        "재주문",
        "홈",
    ] {
        let why = press(vec![line(name, 1060.0, 740.0)], at);
        assert_eq!(why, None, "{name}");
    }
}

#[test]
fn a_button_with_its_amount_beside_the_word_pays_wherever_it_is_pressed() {
    let bar = |word: &str| vec![line("21,000원", 960.0, 740.0), line(word, 1120.0, 742.0)];
    let on_amount = Point::new(960.0, 740.0);
    let between = Point::new(1040.0, 741.0);
    assert_eq!(press(bar("결제하기"), on_amount), Some(PAYS));
    assert_eq!(press(bar("결제하기"), between), Some(PAYS));
    assert_eq!(press(bar("장바구니 보기"), on_amount), None);
    // Its own words say what the button beside it does.
    let two = vec![line("취소", 960.0, 740.0), line("결제하기", 1120.0, 740.0)];
    assert_eq!(press(two, on_amount), None);
}

#[test]
fn a_passcode_and_a_face_are_the_persons() {
    let at = Point::new(1060.0, 500.0);
    let face = vec![line("Face ID로 로그인", 1060.0, 500.0)];
    assert_eq!(press(face, at), Some(PROVES));
    let keypad = vec![
        line("간편 비밀번호 입력", 1060.0, 200.0),
        line("5", 1060.0, 500.0),
    ];
    assert_eq!(press(keypad, at), Some(PROVES));
    assert_eq!(press(vec![line("5", 1060.0, 500.0)], at), None, "a number");
    let typing = [Action::Text("1234".to_owned())];
    let asked = phone(vec![line("Enter passcode", 1060.0, 200.0)], at);
    assert_eq!(why(&asked, &Reach::Frontmost, &typing), Some(PROVES));
    let paste = [Action::Key(Chord::parse("cmd+v").unwrap())];
    assert_eq!(why(&asked, &Reach::Frontmost, &paste), Some(PROVES));
    let home = [Action::Key(Chord::parse("cmd+1").unwrap())];
    assert_eq!(why(&asked, &Reach::Frontmost, &home), None);
    let search = phone(vec![line("검색", 1060.0, 200.0)], at);
    assert_eq!(why(&search, &Reach::Frontmost, &typing), None);
}

#[test]
fn a_screen_nobody_can_read_takes_nothing_and_a_scroll_reads_nothing() {
    let at = Point::new(1060.0, 500.0);
    let shot = picture();
    let blind = FakeComputer::new()
        .with_apps(vec![mirror()])
        .with_windows(phone(Vec::new(), at).windows(WindowScope::All).unwrap())
        .with_screenshot(Target::Region(band(PHONE, at)), shot);
    let reach = Reach::Point(at);
    assert_eq!(why(&blind, &reach, &click(at)), Some(UNREAD));
    let typing = [Action::Text("김치".to_owned())];
    assert_eq!(why(&blind, &Reach::Frontmost, &typing), Some(UNREAD));
    let scroll = [Action::Mouse(Mouse::Scroll {
        at: Some(at),
        dx: 0,
        dy: 5,
    })];
    assert_eq!(why(&blind, &reach, &scroll), None);
    let safari = App {
        bundle_id: Some("com.apple.Safari".to_owned()),
        ..mirror()
    };
    let elsewhere = closed(&blind, &reach, [Some(&safari), None], &click(at));
    assert_eq!(elsewhere, None);
}

#[test]
fn a_slide_to_pay_is_refused_at_either_end() {
    let from = Point::new(960.0, 740.0);
    let to = Point::new(1180.0, 740.0);
    let fake = phone(vec![line("밀어서 결제", 1070.0, 740.0)], from);
    let drag = [Action::Mouse(Mouse::Drag { from, to })];
    assert_eq!(why(&fake, &Reach::Drag(from, to), &drag), Some(PAYS));
}
