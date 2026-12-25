//! Pictures and windows: what is on the screen is where the picture and the list say it is.

use desk_computer::input::{Button, Mouse};
use desk_computer::screen::{Capture, Screenshot, Target, WindowScope};
use desk_computer::{Action, Point, Rect};

use super::driver::{Check, Practice};
use super::pointer::clicked;
use super::seen::{HEIGHT, KNOB, KNOB_SIDE, PAD, PRESSED, Part, STILL, TITLE, TRACK, WIDTH, What};

pub const CHECKS: &[Check] = &[
    ("the_window_is_listed_where_it_stands", listed),
    ("a_press_goes_through_what_stands_over_it", through),
    ("the_displays_hold_the_window", displays),
    ("a_picture_shows_what_changed_and_what_did_not", changed),
    ("a_point_of_a_smaller_picture_is_the_same_place", smaller),
    ("a_close_up_shows_only_its_part", close_up),
];

/// The colour of `shot` at a point of the screen.
fn color(shot: &Screenshot, at: Point) -> [u8; 3] {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(&shot.png));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut pixels).unwrap();
    let whole = |n: f64| n.floor().max(0.0) as usize;
    let x = whole((at.x - shot.bounds.x) * shot.scale);
    let y = whole((at.y - shot.bounds.y) * shot.scale);
    let start = y * info.line_size + x * info.color_type.samples();
    [pixels[start], pixels[start + 1], pixels[start + 2]]
}

/// Whether two colours are the same to an eye: a display's own profile moves them a little.
fn alike(seen: [u8; 3], painted: u32) -> bool {
    let [_, r, g, b] = painted.to_be_bytes();
    let near = |a: u8, b: u8| a.abs_diff(b) <= 40;
    near(seen[0], r) && near(seen[1], g) && near(seen[2], b)
}

fn shot(p: &Practice, capture: &Capture) -> Screenshot {
    p.control.computer().screenshot(capture).unwrap()
}

fn listed(p: &Practice) {
    let windows = p.control.computer().windows(WindowScope::OnScreen).unwrap();
    let ours = windows.iter().find(|w| w.id == p.window.id).unwrap();
    assert_eq!(ours.pid, p.window.pid);
    assert_eq!(ours.title.as_deref(), Some(TITLE));
    let last = p.window.on_screen((WIDTH - 1, HEIGHT - 1));
    let (first, bounds) = (p.window.origin, ours.bounds);
    for corner in [first, last] {
        assert!(bounds.contains(corner), "{corner} is not in {bounds}");
    }
    let front = p.control.computer().front_app().unwrap().unwrap();
    assert_eq!(front.pid, p.window.pid, "it is the app in front");
}

fn through(p: &Practice) {
    let computer = p.control.computer();
    let at = p.window.on_screen(PAD.middle());
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    let first = windows.iter().find(|w| w.shows(at)).unwrap();
    assert_ne!(first.id, p.window.id, "the ring is first in the list");
    assert!(first.layer > 0, "it is no window of an app: {first:?}");
    let hit = computer.window_at(at).unwrap().unwrap();
    assert_eq!((hit.id, hit.pid), (p.window.id, p.window.pid));
    let nothing = computer.window_at(Point::new(-9_000.0, -9_000.0));
    assert_eq!(nothing.unwrap(), None);
    let press = Mouse::Click {
        at,
        button: Button::Left,
        count: 1,
    };
    assert_eq!(p.hears(Action::Mouse(press), clicked(1)).len(), 2);
}

fn displays(p: &Practice) {
    let displays = p.control.computer().displays().unwrap();
    assert!(displays[0].main, "the main display comes first");
    let middle = p.window.on_screen((WIDTH / 2, HEIGHT / 2));
    let holding = displays.iter().filter(|d| d.bounds.contains(middle));
    assert_eq!(holding.count(), 1, "one display holds it: {displays:?}");
}

fn changed(p: &Practice) {
    let window = Capture::of(Target::Window(p.window.id));
    let middle = |part: Part| p.window.on_screen(part.middle());
    let before = shot(p, &window);
    let was = color(&before, middle(PAD));
    let (off, on) = if alike(was, PAD.color) {
        (PAD.color, PRESSED)
    } else {
        (PRESSED, PAD.color)
    };
    assert!(alike(was, off), "{was:?} is not {off:06x}");
    let press = |at| {
        Action::Mouse(Mouse::Click {
            at,
            button: Button::Left,
            count: 1,
        })
    };
    p.hears(press(middle(STILL)), clicked(1));
    let same = shot(p, &window);
    assert_eq!(color(&same, middle(PAD)), was, "a press elsewhere");
    assert_eq!(color(&same, middle(STILL)), color(&before, middle(STILL)));
    p.hears(press(middle(PAD)), clicked(1));
    let after = color(&shot(p, &window), middle(PAD));
    assert!(alike(after, on), "{after:?} is not {on:06x}");
}

fn smaller(p: &Practice) {
    // A picture a third as large, as a brain gets one; the knob is found in it by its colour.
    let home = p.window.on_screen(TRACK.at(200, 100));
    let drag = Mouse::Drag {
        from: p.window.on_screen(TRACK.at(20, 20)),
        to: home,
    };
    p.hears(Action::Mouse(drag), clicked(1));
    let screen = shot(p, &Capture::of(Target::MainDisplay).fit(860, 540));
    assert!(screen.width <= 860 && screen.height <= 540);
    let track = p.window.on_screen((TRACK.x, TRACK.y));
    let within = Rect::new(
        track.x,
        track.y,
        f64::from(TRACK.width),
        f64::from(TRACK.height),
    );
    let knob = middle_of(&screen, KNOB, within).expect("the knob is in the picture");
    assert!(knob.distance(home) <= 3.0, "{knob} is not {home}");
    let press = Mouse::Click {
        at: knob,
        button: Button::Left,
        count: 1,
    };
    let heard = p.hears(Action::Mouse(press), clicked(1));
    let down = heard.iter().find(|s| s.what == What::Down).unwrap();
    let off = (down.x - f64::from(TRACK.x + 200)).hypot(down.y - f64::from(TRACK.y + 100));
    assert!(off <= f64::from(KNOB_SIDE) / 2.0, "{off} from the knob");
}

/// The middle, on the screen, of what has `painted`'s colour in a part of a picture.
fn middle_of(shot: &Screenshot, painted: u32, within: Rect) -> Option<Point> {
    let step = 1.0 / shot.scale;
    let across = (0..shot.width).map(|x| shot.bounds.x + (f64::from(x) + 0.5) * step);
    let down = |y: u32| shot.bounds.y + (f64::from(y) + 0.5) * step;
    let pixels = pixels_of(shot);
    let (mut sum, mut count) = ((0.0, 0.0), 0.0);
    for (x, at) in across.enumerate() {
        for y in 0..shot.height {
            let point = Point::new(at, down(y));
            if within.contains(point) && alike(pixels(x, y as usize), painted) {
                sum = (sum.0 + point.x, sum.1 + point.y);
                count += 1.0;
            }
        }
    }
    (count > 0.0).then(|| Point::new(sum.0 / count, sum.1 / count))
}

fn pixels_of(shot: &Screenshot) -> impl Fn(usize, usize) -> [u8; 3] {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(shot.png.clone()));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut pixels).unwrap();
    let (row, each) = (info.line_size, info.color_type.samples());
    move |x, y| {
        let start = y * row + x * each;
        [pixels[start], pixels[start + 1], pixels[start + 2]]
    }
}

fn close_up(p: &Practice) {
    let from = p.window.on_screen((PAD.x, PAD.y));
    let part = Rect::new(from.x, from.y, f64::from(PAD.width), f64::from(PAD.height));
    let close = shot(p, &Capture::of(Target::Region(part)));
    let (bounds, scale) = (close.bounds, close.scale);
    assert!(
        (bounds.x - part.x).abs() < 1.0 && (bounds.width - part.width).abs() < 1.0,
        "{bounds} is not {part}"
    );
    assert!(scale >= 1.0, "no smaller than the screen: {scale}");
    let pad = color(&close, p.window.on_screen(PAD.middle()));
    assert!(alike(pad, PAD.color) || alike(pad, PRESSED), "{pad:?}");
    for corner in [PAD.at(1, 1), PAD.at(PAD.width - 2, PAD.height - 2)] {
        let seen = color(&close, p.window.on_screen(corner));
        assert_eq!(seen, pad, "nothing around it is in it");
    }
}
