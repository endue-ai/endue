//! What must hold for any text of a theme's and of a keymap's (#927). The property tests check it
//! here, and the fuzz targets in `fuzz/` as they search for text it does not hold for.

use crate::input::keymap::{MAX_SEQUENCE, Platform, canonical, format_combo, parse_sequence};
use crate::theme::{ChromeTheme, Tokens, css};
use crate::types::{Color, Shadow};

/// A token's value.
pub fn theme_value(bytes: &[u8]) {
    let value = String::from_utf8_lossy(bytes);
    if let Some(length) = css::length(&value) {
        assert!(length.is_finite(), "{length}");
    }
    if let Some(color) = css::color(&value) {
        assert_color(color);
    }
    if let Some(Some(shadow)) = css::shadow(&value) {
        assert_shadow(shadow);
    }
    if let Some(gradient) = css::gradient(&value) {
        assert!(gradient.angle.is_finite(), "{gradient:?}");
        assert_color(gradient.from);
        assert_color(gradient.to);
    }
}

/// A theme's tokens: a line for each, its name and its value.
pub fn theme_tokens(bytes: &[u8]) {
    let table = String::from_utf8_lossy(bytes);
    let lines = || table.lines().filter_map(|line| line.split_once(": "));
    let tokens: Tokens = lines().collect();
    for (name, _) in lines() {
        let resolved = tokens.resolve(name).unwrap_or_default();
        assert!(resolved.len() <= 64 << 10, "{}", resolved.len());
        theme_value(resolved.as_bytes());
        let number = tokens.number(name);
        assert!(number.is_none_or(f32::is_finite), "{number:?}");
    }
    let theme = ChromeTheme::from_tokens(&tokens);
    for style in [&theme.window.title, &theme.bar.text, &theme.toast.text] {
        assert!((1.0..=256.0).contains(&style.size), "{}", style.size);
    }
}

/// The keys of a keymap's entry.
pub fn keys(bytes: &[u8]) {
    let text = String::from_utf8_lossy(bytes);
    match parse_sequence(&text) {
        Ok(chords) => {
            assert!(text.len() <= 4 * MAX_SEQUENCE);
            assert_eq!(chords.join(" "), text);
        }
        Err(why) => assert!(why.len() <= 8 * MAX_SEQUENCE + 128, "{why}"),
    }
    for platform in [Platform::Mac, Platform::Other] {
        let combo = canonical(&text, platform);
        assert_eq!(canonical(&combo, platform), combo, "read once or again");
        let shown = format_combo(&combo, platform);
        assert!(combo.len().max(shown.len()) <= 4 * text.len(), "{combo:?}");
    }
}

fn assert_color(color: Color) {
    let channels = [color.r, color.g, color.b, color.a];
    let all = channels.iter().all(|c| (0.0..=1.0).contains(c));
    assert!(all, "{color:?}");
}

fn assert_shadow(shadow: Shadow) {
    let Shadow {
        offset,
        blur,
        spread,
        color,
    } = shadow;
    let all = [offset.x, offset.y, blur, spread].map(f32::is_finite);
    assert!(all == [true; 4], "{shadow:?}");
    assert_color(color);
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time};

    #[test]
    fn any_value_of_a_theme_is_read() {
        let values = [
            "#141416",
            "#00000080",
            "rgba(182, 163, 245, 0.12)",
            "hsl(210deg 100% 50% / 12%)",
            "oklch(0.7 0.12 145)",
            "color-mix(in srgb, #1e1d21 85%, transparent)",
            "color-mix(in srgb, color-mix(in srgb, #000, #fff 30%) 20%, rgb(1 2 3) 70%)",
            "color-mix(in srgb, #fff 150%, #000)",
            "color-mix(in srgb, #fff -50%, #000)",
            "color-mix(in srgb, #fff NaN%, #000)",
            "1.5rem",
            "-12.5px",
            "inset 0 -2px 0 #b6a3f5, 0 8px 24px -4px rgba(0, 0, 0, 0.45)",
            "linear-gradient(135deg, #102030, rgba(255, 255, 255, 0.5))",
        ];
        hold(&values, super::theme_value);
    }

    #[test]
    fn a_long_value_of_a_theme_is_read_in_time() {
        let mixes = 1 << 15;
        let long = [
            "color-mix(in srgb, ".repeat(mixes) + "#000" + &", #fff)".repeat(mixes),
            "(".repeat(1 << 20),
            "0 1px #000,".repeat(1 << 16),
            format!("rgb({})", "1,".repeat(1 << 19)),
        ];
        in_time(move || long.map(|value| super::theme_value(value.as_bytes())));
    }

    #[test]
    fn any_tokens_of_a_theme_are_read() {
        let tables = [
            "radiusLg: 12px\ntoastRadius: var(--desk-radius-lg)\ndeep: var(--desk-toast-radius)",
            "textSm: 14px\nfontSans: \"Inter\", sans-serif\nblur: 20px\nopacity: 0.5",
            "textSm: 1000000px\ntextXs: -1px\nopacity: inf",
            "card: #1d1c19\nsurface: color-mix(in srgb, var(--desk-card) 85%, transparent)",
            "shadowMd: 0 8px 24px var(--desk-ink, rgba(0, 0, 0, 0.45))\nbackdrop: linear-gradient(#000, #fff)",
            "loopA: var(--desk-loop-b)\nloopB: var(--desk-loop-a) var(--desk-nowhere, 6px)",
        ];
        hold(&tables, super::theme_tokens);
    }

    /// Each token names the one before it many times, so the last stands for a great many, whether or
    /// not the first holds anything.
    #[test]
    fn tokens_that_name_each_other_many_times_are_read_in_time() {
        for first in ["1px ", ""] {
            let many = |n| format!("t{n}: {}\n", format!("var(--desk-t{})", n - 1).repeat(64));
            let table = format!("t0: {first}\n{}", (1..8).map(many).collect::<String>());
            in_time(move || super::theme_tokens(table.as_bytes()));
        }
        let wide = format!("t0: 1px\nt1: {}", "var(--desk-t0)".repeat(1 << 16));
        in_time(move || super::theme_tokens(wide.as_bytes()));
    }

    #[test]
    fn any_keys_are_read() {
        let keys = [
            "Mod+K Mod+S",
            "Ctrl+C p f",
            "Control+Shift+?",
            "Meta++",
            "Alt+Option+\u{e9}",
            "Escape",
        ];
        hold(&keys, super::keys);
        let long = "Mod+".repeat(1 << 18);
        in_time(move || super::keys(long.as_bytes()));
    }
}
