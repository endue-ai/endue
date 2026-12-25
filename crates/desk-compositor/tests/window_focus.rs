//! The window in use is marked among overlapping windows by its title alone (#1015): it keeps the
//! text colour while every other window mutes its title. Every window, in use or not, keeps the
//! medium shadow; the border follows the focus as it did before, and nothing is faded with opacity.
//! No GPU: the looks are the bridge's theme.tokens vectors, endue dark, endue light and amber.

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
fn the_window_in_use_keeps_its_title_in_the_text_colour_and_the_others_mute_theirs() {
    for suffix in ["", "-light", "-amber"] {
        let tokens = look(suffix);
        let colour = |name: &str| {
            tokens
                .color(name)
                .unwrap_or_else(|| panic!("{suffix} {name}"))
        };
        let medium = tokens
            .shadow("shadowMd")
            .unwrap_or_else(|| panic!("{suffix} shadowMd"));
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
        // The border follows the focus as it did before #1015; the shadow is the same for both.
        let in_use = Seen {
            border: Some(colour("input")),
            shadow: medium,
            title: colour("text"),
            opacity: 1.0,
        };
        let other = Seen {
            border: Some(colour("border")),
            shadow: medium,
            title: colour("textMuted"),
            opacity: 1.0,
        };
        assert_ne!(in_use.title, other.title, "{suffix}: two title colours");
        assert_eq!(seen(&scene, &front), in_use, "{suffix}: the window in use");
        assert_eq!(seen(&scene, &back), other, "{suffix}: the other window");
        // Muted by its colour, never by fading.
        assert_eq!(other.title.a, 1.0, "{suffix}");

        // The focus moves to the back window: the titles swap their colours, each border follows
        // the focus as before, every shadow stays the medium one and no opacity changes.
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
