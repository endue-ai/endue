//! The overlay's colours come from the theme's tokens (ADR 0635), with its own where one is
//! missing, and its numbers stay readable on their badges.

use desk_compositor::{Color, Tokens};
use desk_overlay::{Look, contrast, deeper};

fn tokens(pairs: &[(&str, &str)]) -> Tokens {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect()
}

fn near(a: Color, b: Color) -> bool {
    (a.r - b.r).abs() < 0.01 && (a.g - b.g).abs() < 0.01 && (a.b - b.b).abs() < 0.01
}

#[test]
fn the_theme_tokens_colour_the_numbers_and_the_ring() {
    let look = Look::from_tokens(&tokens(&[
        ("primary", "#7c3aed"),
        ("primaryForeground", "#ffffff"),
        ("accent", "#f59e0b"),
        ("tooltip", "#111827"),
        ("tooltipText", "#f9fafb"),
    ]));
    assert!(near(look.badge, Color::hex(0x7c3aed)), "{look:?}");
    assert!(near(look.number, Color::WHITE));
    assert!(near(look.ring, Color::hex(0xf59e0b)));
    assert!(near(look.caption, Color::hex(0x111827)));
    assert!(near(look.caption_text, Color::hex(0xf9fafb)));
}

#[test]
fn without_a_theme_the_overlay_keeps_its_own_look() {
    let look = Look::from_tokens(&Tokens::default());
    assert_eq!(look, Look::default());
    for color in [
        look.badge,
        look.number,
        look.ring,
        look.caption,
        look.caption_text,
    ] {
        assert!(color.a > 0.5, "every colour shows: {look:?}");
    }
    assert!(contrast(look.number, look.badge) >= 4.5, "{look:?}");
    assert!(contrast(look.caption_text, look.caption) >= 4.5, "{look:?}");
}

#[test]
fn a_number_stays_readable_on_a_badge_the_theme_made_light() {
    // A light primary with a light foreground: the number turns dark rather than vanish.
    let look = Look::from_tokens(&tokens(&[
        ("primary", "#fde68a"),
        ("primaryForeground", "#fefce8"),
    ]));
    assert!(contrast(look.number, look.badge) >= 4.5, "{look:?}");
}

#[test]
fn a_steps_number_reads_on_its_badge() {
    for accent in ["#f59e0b", "#1d4ed8", "#fde68a", "#111827"] {
        let look = Look::from_tokens(&tokens(&[("accent", accent)]));
        let on = Color {
            a: 1.0,
            ..look.ring
        };
        assert!(
            contrast(look.step_text, on) >= 4.5,
            "{accent}: {:?} on {:?}",
            look.step_text,
            look.ring
        );
    }
}

#[test]
fn a_deeper_shade_is_darker_and_keeps_its_hue() {
    let gold = Color::hex(0xe8c98a);
    let deep = deeper(gold);
    let near = |a: f32, b: f32| (a - b).abs() < 0.03;
    let wanted = Color::hex(0xd4a85f);
    assert!(near(deep.r, wanted.r) && near(deep.g, wanted.g) && near(deep.b, wanted.b));
    assert!(contrast(deep, Color::WHITE) > contrast(gold, Color::WHITE));
    // A grey, black and white have no hue to keep.
    for plain in [Color::hex(0x808080), Color::hex(0x000000), Color::WHITE] {
        let deep = deeper(plain);
        assert!(near(deep.r, deep.g) && near(deep.g, deep.b) && deep.r <= plain.r);
    }
}
