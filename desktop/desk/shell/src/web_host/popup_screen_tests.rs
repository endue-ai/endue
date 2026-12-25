use std::time::{Duration, Instant};

use cef::Rect;

use super::{App, Placed, SETTLE, Screen, Turn, settled, turn};
use crate::web_host::render::popup::Popup;
use crate::web_host::view::View;

fn rect(x: i32, y: i32, width: i32, height: i32) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// `[x, y, width, height]` of a CEF rect, which has no equality of its own.
fn quad(r: Rect) -> [i32; 4] {
    [r.x, r.y, r.width, r.height]
}

/// A 1280 × 800 app window: between its bars and under Eris at home (`desk_wm::host::bars`).
const APP: App = App {
    width: 1280,
    height: 800,
    free: [104, 190, 1072, 498],
};

/// A first window's pane in it.
const PANE: Placed = Placed {
    x: 849,
    y: 295,
    app: APP,
};

#[test]
fn a_view_drawn_nowhere_yet_is_its_own_screen() {
    let screen = Screen::default();
    assert_eq!(quad(screen.view_rect((326, 169))), [0, 0, 326, 169]);
    let (whole, free) = screen.rects((326, 169));
    assert_eq!(
        (quad(whole), quad(free)),
        ([0, 0, 326, 169], [0, 0, 326, 169])
    );
    assert_eq!(quad(screen.view_rect((0, 0))), [0, 0, 1, 1], "never empty");
    assert!(!screen.due(Instant::now(), true));
}

#[test]
fn a_view_tells_its_browser_where_it_rests_and_answers_only_what_it_told() {
    let t0 = Instant::now();
    let mut screen = Screen::default();
    screen.placed(PANE, t0);
    assert!(!screen.due(t0, true), "not at rest yet");
    assert!(
        !screen.due(t0 + SETTLE, false),
        "a resize in flight, or a popup open"
    );
    assert_eq!(
        quad(screen.view_rect((326, 169))),
        [0, 0, 326, 169],
        "untold"
    );
    assert!(screen.due(t0 + SETTLE, true));
    screen.tell(1, Instant::now());
    assert_eq!(quad(screen.view_rect((326, 169))), [849, 295, 326, 169]);
    let (whole, free) = screen.rects((326, 169));
    assert_eq!(quad(whole), [0, 0, 1280, 800], "the app window");
    assert_eq!(quad(free), [104, 190, 1072, 498], "less its bars");
    assert!(!screen.due(t0 + 2 * SETTLE, true), "told");
    // The same place again is no move; a glide is told only where it stops.
    let t1 = t0 + Duration::from_secs(1);
    screen.placed(PANE, t1);
    assert!(!screen.due(t1 + SETTLE, true));
    for (i, x) in [700, 600, 500].into_iter().enumerate() {
        let at = t1 + Duration::from_millis(16 * i as u64);
        screen.placed(Placed { x, ..PANE }, at);
        assert!(
            !screen.due(at + Duration::from_millis(16), true),
            "{x}: moving"
        );
    }
    assert_eq!(
        screen.view_rect((326, 169)).x,
        849,
        "what it told, till it tells again"
    );
    assert!(screen.due(t1 + Duration::from_millis(32) + SETTLE, true));
    screen.tell(1, Instant::now());
    assert_eq!(screen.view_rect((326, 169)).x, 500);
    // A new app window size is a new screen too.
    let wider = App { width: 1440, ..APP };
    screen.placed(
        Placed {
            x: 500,
            app: wider,
            ..PANE
        },
        t1 + Duration::from_secs(1),
    );
    assert!(screen.due(t1 + Duration::from_secs(2), true));
}

#[test]
fn an_app_window_is_whole_pixels_and_its_free_area_lies_inside_it() {
    let app = App::new((1279.6, 800.2), [103.5, 190.0, 1072.0, 498.4]);
    assert_eq!(
        (app.width, app.height, app.free),
        (1280, 800, [104, 190, 1072, 498])
    );
    // The free area of a small app keeps windows' smallest size: never past the app.
    let small = App::new((300.0, 200.0), [104.0, 190.0, 240.0, 160.0]);
    assert_eq!(small.free, [104, 190, 196, 10]);
    let none = App::new((0.0, 0.0), [0.0, 0.0, 0.0, 0.0]);
    assert_eq!((none.width, none.height, none.free), (1, 1, [0, 0, 1, 1]));
    assert_eq!(
        Placed::new(848.6, 294.4, app),
        Placed {
            x: 849,
            y: 294,
            app
        }
    );
}

#[test]
fn a_view_settles_shown_painted_at_its_size_and_with_no_popup_open() {
    let mut view = View::new("main.e2e-popup", (326, 169), 2.0, false);
    assert!(!settled(&view), "nothing painted yet");
    view.next_frame((652, 338));
    view.counts.paints += 1;
    assert!(settled(&view));
    view.screen.tell(1, Instant::now());
    assert!(
        !settled(&view),
        "told, and no paint since: CEF holds the view's bounds"
    );
    view.counts.software_paints += 1;
    assert!(settled(&view), "painted since");
    view.size = (400, 169);
    assert!(!settled(&view), "a resize in flight");
    view.next_frame((801, 338));
    assert!(settled(&view), "a pixel's rounding apart");
    view.hidden = true;
    assert!(!settled(&view), "hidden");
    view.hidden = false;
    view.popup = Popup::default();
    view.popup.shown(true);
    view.popup.sized(&rect(160, 38, 218, 281));
    assert!(!settled(&view), "a popup open where the old screen put it");
}

#[test]
fn a_new_scale_tells_the_screen_with_it() {
    let mut view = View::new("main.e2e-popup", (326, 169), 1.0, false);
    view.screen.placed(PANE, Instant::now());
    assert!(!view.rescaled());
    assert_eq!(view.screen.view_rect(view.size).x, 0);
    view.scale = 2.0;
    assert!(view.rescaled(), "CEF reads the screen now");
    assert_eq!(quad(view.screen.view_rect(view.size)), [849, 295, 326, 169]);
}

/// A view told its screen is held by CEF until it paints again: a size sent meanwhile needs a
/// frame of the view first (`resized`).
#[test]
fn a_view_told_its_screen_is_held_until_it_paints_again() {
    let mut screen = Screen::default();
    assert!(!screen.held(0), "never told: nothing holds it");
    screen.placed(PANE, Instant::now());
    assert!(!screen.held(3), "placed, not told yet");
    screen.tell(3, Instant::now());
    assert!(screen.held(3), "told at its third paint, none since");
    assert!(!screen.held(4), "it painted: the hold ended");
    // Told again where it rests next, it is held anew.
    screen.tell(7, Instant::now());
    assert!(screen.held(7));
    assert!(!screen.held(8));
}

/// A page that paints nothing for its new screen hears the next one too: a frame of it is asked for
/// once, and it is told after the paint. It heard its first place and no other before.
#[test]
fn a_still_page_moved_again_is_asked_for_a_frame_and_told_after_it() {
    let t0 = Instant::now();
    let mut view = still_page();
    view.screen.placed(PANE, t0);
    assert_eq!(turn(&mut view, t0), Turn::Nothing, "not at rest yet");
    let told = t0 + SETTLE;
    assert_eq!(turn(&mut view, told), Turn::Screen);
    let on = told + SETTLE / 10;
    view.screen.placed(Placed { x: 700, ..PANE }, on);
    // At rest there as the first telling has waited its `SETTLE` out.
    let rest = on + SETTLE;
    view.hidden = true;
    assert_eq!(turn(&mut view, rest), Turn::Nothing, "hidden");
    view.hidden = false;
    view.popup.shown(true);
    view.popup.sized(&rect(160, 38, 218, 281));
    assert_eq!(turn(&mut view, rest), Turn::Nothing, "a popup is open");
    view.popup.shown(false);
    assert_eq!(turn(&mut view, rest), Turn::Frame);
    assert_eq!(turn(&mut view, rest + SETTLE), Turn::Nothing, "asked once");
    view.counts.paints += 1;
    assert_eq!(turn(&mut view, rest + SETTLE), Turn::Screen);
    assert_eq!(view.screen.view_rect(view.size).x, 700);
}

/// A frame on its way as the screen was told ends no hold: a page that painted that one alone is
/// asked for another. One that goes on painting is left alone.
#[test]
fn a_page_that_paints_less_than_two_frames_for_its_screen_is_asked_for_one() {
    let t0 = Instant::now();
    for (since, asked) in [(0, true), (1, true), (2, false), (60, false)] {
        let mut view = still_page();
        view.screen.placed(PANE, t0);
        assert_eq!(turn(&mut view, t0 + SETTLE), Turn::Screen);
        view.counts.paints += since;
        let early = t0 + SETTLE + SETTLE / 2;
        assert_eq!(turn(&mut view, early), Turn::Nothing, "{since}: too soon");
        let expected = if asked { Turn::Frame } else { Turn::Nothing };
        assert_eq!(turn(&mut view, t0 + 2 * SETTLE), expected, "{since}");
        assert_eq!(turn(&mut view, t0 + 9 * SETTLE), Turn::Nothing, "{since}");
    }
    let mut never = still_page();
    assert_eq!(
        turn(&mut never, t0 + SETTLE),
        Turn::Nothing,
        "drawn nowhere"
    );
    // A window's own page is asked for its frame as it is told, and for no other: a window
    // dragged and held still paints it once.
    let mut window = still_page();
    window.surface = "window:w1".into();
    window.screen.placed(PANE, t0);
    assert_eq!(turn(&mut window, t0 + SETTLE), Turn::Screen);
    window.counts.paints += 1;
    assert_eq!(turn(&mut window, t0 + 2 * SETTLE), Turn::Nothing);
}

/// The popup fixture's page after its first paint, still from then on.
fn still_page() -> View {
    let mut view = View::new("main.e2e-popup", (326, 169), 2.0, false);
    view.next_frame((652, 338));
    view.counts.paints += 1;
    view
}

/// A resize asks a held view for a whole frame once a telling: a page that paints nothing for it
/// is not asked again at every size of a glide.
#[test]
fn a_held_view_is_asked_for_one_frame_a_telling() {
    let mut screen = Screen::default();
    assert!(!screen.ask_frame(0), "never told");
    screen.placed(PANE, Instant::now());
    screen.tell(3, Instant::now());
    assert!(screen.ask_frame(3), "the first resize after the telling");
    assert!(!screen.ask_frame(3), "the sizes that follow, no paint yet");
    assert!(!screen.ask_frame(3));
    assert!(screen.held(3), "still held: its paint has not come");
    // It painted, then is told again: asked once more at its next resize.
    assert!(!screen.ask_frame(4));
    screen.tell(4, Instant::now());
    assert!(screen.ask_frame(4));
    assert!(!screen.ask_frame(4));
}
