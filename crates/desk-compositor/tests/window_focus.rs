//! The window in use stands out among overlapping windows (#1015): its frame casts the theme's large
//! shadow and its title keeps the text colour, while every other window keeps the medium shadow and
//! mutes its title. The border is the one it had, and nothing is faded with opacity. No GPU: the
//! looks are the bridge's theme.tokens vectors, endue dark, endue light and amber.

mod support;

use desk_compositor::*;
use support::look;

/// What a window's chrome shows: its border, its shadow, its title's colour and its group's opacity.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Seen {
    border: Option<Color>,
    shadow: Option<Shadow>,
    title: Color,
    opacity: f32,
}

fn seen(scene: &Scene, window: &WindowChrome) -> Seen {
    let kind = |id| scene.node(id).map(|node| node.kind.clone());
    let Some(NodeKind::Rect(frame)) = kind(window.frame) else {
        panic!("a frame")
    };
    let Some(NodeKind::Text(title)) = kind(window.title) else {
        panic!("a title")
    };
    let Some(NodeKind::Group(group)) = kind(window.group) else {
        panic!("a group")
    };
    Seen {
        border: frame.stroke.map(|stroke| stroke.color),
        shadow: frame.shadow,
        title: title.style.color,
        opacity: group.opacity,
    }
}

#[test]
fn the_window_in_use_casts_the_large_shadow_and_the_others_mute_their_titles() {
    for suffix in ["", "-light", "-amber"] {
        let tokens = look(suffix);
        let colour = |name: &str| {
            tokens
                .color(name)
                .unwrap_or_else(|| panic!("{suffix} {name}"))
        };
        let shadow = |name: &str| {
            tokens
                .shadow(name)
                .unwrap_or_else(|| panic!("{suffix} {name}"))
        };
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::from_tokens(&tokens));
        let root = scene.root();
        let back = Rect::new(300.0, 40.0, 400.0, 300.0);
        let back = chrome
            .window(&mut scene, root, back, "Notes", Some("today"), false)
            .unwrap();
        let front = Rect::new(60.0, 120.0, 400.0, 300.0);
        let front = chrome
            .window(&mut scene, root, front, "Files", None, true)
            .unwrap();
        let in_use = Seen {
            border: Some(colour("input")),
            shadow: shadow("shadowLg"),
            title: colour("text"),
            opacity: 1.0,
        };
        let other = Seen {
            border: Some(colour("border")),
            shadow: shadow("shadowMd"),
            title: colour("textMuted"),
            opacity: 1.0,
        };
        assert_ne!(in_use.shadow, other.shadow, "{suffix}: two shadows");
        assert_eq!(seen(&scene, &front), in_use, "{suffix}: the window in use");
        assert_eq!(seen(&scene, &back), other, "{suffix}: the other window");
        // Muted by its colour, never by fading.
        assert_eq!(other.title.a, 1.0, "{suffix}");

        // The focus moves to the back window: the two swap their looks, the border as before.
        chrome.set_focused(&mut scene, &front, false).unwrap();
        chrome.set_focused(&mut scene, &back, true).unwrap();
        assert_eq!(seen(&scene, &back), in_use, "{suffix}: focused now");
        assert_eq!(seen(&scene, &front), other, "{suffix}: not in use now");
        // A new look keeps which window is in use.
        chrome.set_theme(&mut scene, ChromeTheme::from_tokens(&tokens));
        assert_eq!(seen(&scene, &back), in_use, "{suffix}: after a new look");
        assert_eq!(seen(&scene, &front), other, "{suffix}: after a new look");
    }
}
